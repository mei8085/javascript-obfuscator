import { assert } from 'chai';

import { NO_ADDITIONAL_NODES_PRESET } from '../../../../../src/options/presets/NoCustomNodes';

import { IdentifierNamesGenerator } from '../../../../../src/enums/generators/identifier-names-generators/IdentifierNamesGenerator';

import { readFileAsString } from '../../../../helpers/readFileAsString';

import { JavaScriptObfuscator } from '../../../../../src/JavaScriptObfuscatorFacade';

/**
 * Behavior contracts for the combination of:
 *   - `DeadCodeInjectionTransformer` (runs first, wraps block statements in opaque `if/else` branches)
 *   - `BlockStatementControlFlowTransformer` (runs next, flattens both the live and the injected
 *     branch bodies into independent `while/switch` state machines)
 *
 * The injected branch is dead code and must stay unreachable; modern syntax expressions must keep
 * their structure; nested functions must keep their scopes and closures intact.
 */
describe('DeadCodeInjection + BlockStatementControlFlowTransformer integration', function () {
    this.timeout(120000);

    const evaluationSamplesCount: number = 30;

    /**
     * Dead-code injection wraps a block statement into an opaque `if (...) { <live branch> } else { <dead branch> }`
     * structure. An `else` clause is only introduced by dead-code injection - none of the fixtures use `else`
     * in their source code, and no other transformer emits one. The comparison operator of the `if` condition is
     * later rewritten by binary-expression control-flow replacers, so the branch boundary itself is the stable
     * signature. Works in both compact (`}else{`) and expanded (`} else {`) output.
     */
    const deadCodeIfElseRegExp: RegExp = /\} *else *\{/;

    /**
     * Control flow flattening wraps statement sequences in a `while (!![]) { switch (...) { ... } }` state machine.
     */
    const controlFlowSwitchRegExp: RegExp = /while *\(!!\[\]\) *\{[\s\S]{0,200}?switch *\(/;

    const combinedOptions = {
        ...NO_ADDITIONAL_NODES_PRESET,
        controlFlowFlattening: true,
        controlFlowFlatteningThreshold: 1,
        deadCodeInjection: true,
        deadCodeInjectionThreshold: 1
    };

    /**
     * Runs code in an isolated function scope and serializes every observable value it publishes
     * on the sandbox object. Used to compare obfuscated output against the unmodified baseline.
     *
     * @param {string} code
     * @returns {string}
     */
    const evaluateAndSerialize: (code: string) => string = (code: string): string => {
        const sandbox: Record<string, unknown> = {};
        const runner: (globalThisValue: Record<string, unknown>, promiseConstructor: PromiseConstructor) => void =
            new Function(
                'globalThis',
                'Promise',
                code
            ) as (
                globalThisValue: Record<string, unknown>,
                promiseConstructor: PromiseConstructor
            ) => void;

        runner(sandbox, Promise);

        return JSON.stringify(sandbox);
    };

    /**
     * Repeatedly obfuscates the same source with fresh random state and asserts that every obfuscated
     * artifact evaluates to exactly the same observable result as the original code.
     *
     * @param {string} code
     * @param {Partial<typeof combinedOptions>} optionOverrides
     * @returns {{ baseline: string, mismatches: string[], evaluationErrors: string[] }}
     */
    const assertBehavioralEquivalence = (
        code: string,
        optionOverrides: Partial<typeof combinedOptions> = {}
    ): { baseline: string; mismatches: string[]; evaluationErrors: string[] } => {
        const options = {
            ...combinedOptions,
            ...optionOverrides
        };
        const baseline: string = evaluateAndSerialize(code);
        const mismatches: string[] = [];
        const evaluationErrors: string[] = [];

        for (let i: number = 0; i < evaluationSamplesCount; i++) {
            const obfuscatedCode: string = JavaScriptObfuscator.obfuscate(code, options).getObfuscatedCode();

            try {
                const observed: string = evaluateAndSerialize(obfuscatedCode);

                if (observed !== baseline) {
                    mismatches.push(observed);
                }
            } catch (error) {
                evaluationErrors.push((error as Error).message);
            }
        }

        return {
            baseline,
            mismatches,
            evaluationErrors
        };
    };

    describe('Variant #1: both transforms coexist in the same output', () => {
        let obfuscatedCode: string;

        before(() => {
            const code: string = readFileAsString(__dirname + '/fixtures/basic-combination.js');

            obfuscatedCode = JavaScriptObfuscator.obfuscate(code, combinedOptions).getObfuscatedCode();
        });

        it('should keep the dead-code injection `if/else` branch structure', () => {
            assert.match(obfuscatedCode, deadCodeIfElseRegExp);
        });

        it('should keep the control-flow-flattening `while/switch` state machine structure', () => {
            assert.match(obfuscatedCode, controlFlowSwitchRegExp);
        });

        it('should flatten both branches of an injected `if/else` into separate state machines', () => {
            const switchCount: number = (obfuscatedCode.match(/switch *\(/g) || []).length;

            assert.isAtLeast(switchCount, 2, 'each injected branch should be flattened independently');
        });

        it('should preserve the runtime behavior of the original code across randomized runs', () => {
            const code: string = readFileAsString(__dirname + '/fixtures/basic-combination.js');
            const { mismatches, evaluationErrors } = assertBehavioralEquivalence(code);

            assert.deepEqual(evaluationErrors, []);
            assert.deepEqual(mismatches, []);
        });
    });

    describe('Variant #2: nested functions keep their scopes and closures', () => {
        let result: { baseline: string; mismatches: string[]; evaluationErrors: string[] };

        before(() => {
            const code: string = readFileAsString(__dirname + '/fixtures/nested-functions.js');

            result = assertBehavioralEquivalence(code);
        });

        it('should evaluate every obfuscated sample without errors', () => {
            assert.deepEqual(result.evaluationErrors, []);
        });

        it('should produce identical observable results for outer, middle and inner scopes', () => {
            assert.deepEqual(result.mismatches, []);
        });

        it('should not let injected branch identifiers collide with closure bindings', () => {
            const code: string = readFileAsString(__dirname + '/fixtures/nested-functions.js');
            const { mismatches, evaluationErrors } = assertBehavioralEquivalence(code, {
                identifierNamesGenerator: IdentifierNamesGenerator.MangledIdentifierNamesGenerator
            });

            assert.deepEqual(evaluationErrors, []);
            assert.deepEqual(mismatches, []);
        });
    });

    describe('Variant #3: modern syntax expressions keep their structure', () => {
        let result: { baseline: string; mismatches: string[]; evaluationErrors: string[] };

        before(() => {
            const code: string = readFileAsString(__dirname + '/fixtures/modern-syntax.js');

            result = assertBehavioralEquivalence(code);
        });

        it('should evaluate every obfuscated sample without errors', () => {
            assert.deepEqual(result.evaluationErrors, []);
        });

        it('should preserve optional chaining, nullish coalescing, spread, destructuring and template literals', () => {
            assert.deepEqual(result.mismatches, []);
        });

        it('should keep the same behavior with the string array enabled', () => {
            const code: string = readFileAsString(__dirname + '/fixtures/modern-syntax.js');
            const { mismatches, evaluationErrors } = assertBehavioralEquivalence(code, {
                stringArray: true,
                stringArrayThreshold: 1
            });

            assert.deepEqual(evaluationErrors, []);
            assert.deepEqual(mismatches, []);
        });
    });

    describe('Variant #4: injection boundaries are respected', () => {
        let result: { baseline: string; mismatches: string[]; evaluationErrors: string[] };

        before(() => {
            const code: string = readFileAsString(__dirname + '/fixtures/injection-boundary.js');

            result = assertBehavioralEquivalence(code);
        });

        it('should evaluate every obfuscated sample without errors', () => {
            assert.deepEqual(result.evaluationErrors, []);
        });

        it('should preserve the behavior of short, empty and loop-control block statements', () => {
            assert.deepEqual(result.mismatches, []);
        });

        it('should keep `break` and `continue` control flow intact inside flattened blocks', () => {
            const baseline: Record<string, unknown> = JSON.parse(result.baseline);
            const boundaryState: any = baseline.__dcicffInjectionBoundary;

            assert.deepEqual(boundaryState.breakLoop, {
                collected: ['v0', 'v1', 'v2', 'v3', 'v4'],
                stopped: true,
                index: 5
            });
            assert.deepEqual(boundaryState.continueLoop, {
                collected: ['c1', 'c3', 'c5'],
                skipped: 3
            });
        });
    });

    describe('Variant #5: prohibited constructs are excluded from dead-code collection', () => {
        let result: { baseline: string; mismatches: string[]; evaluationErrors: string[] };

        before(() => {
            const code: string = readFileAsString(__dirname + '/fixtures/prohibited-nodes.js');

            result = assertBehavioralEquivalence(code);
        });

        it('should evaluate every obfuscated sample without errors', () => {
            assert.deepEqual(result.evaluationErrors, []);
        });

        it('should preserve `await`, `yield`, `super`, private identifiers and `for-await` behavior', () => {
            assert.deepEqual(result.mismatches, []);
        });

        it('should keep the private class field value and generator sequence stable', () => {
            const baseline: Record<string, unknown> = JSON.parse(result.baseline);
            const prohibitedState: any = baseline.__dcicffProhibitedNodes;

            assert.equal(prohibitedState.secret, 14);
            assert.deepEqual(prohibitedState.generated, [3, 7]);
        });
    });

    describe('Variant #6: injected branches stay unreachable and cannot mutate live state', () => {
        let result: { baseline: string; mismatches: string[]; evaluationErrors: string[] };

        before(() => {
            const code: string = readFileAsString(__dirname + '/fixtures/dead-branch-unreachability.js');

            result = assertBehavioralEquivalence(code);
        });

        it('should evaluate every obfuscated sample without errors', () => {
            assert.deepEqual(result.evaluationErrors, []);
        });

        it('should never observe side effects or state changes coming from the dead branch', () => {
            assert.deepEqual(result.mismatches, []);
        });

        it('should produce deterministic results for a fixed seed', () => {
            const code: string = readFileAsString(__dirname + '/fixtures/dead-branch-unreachability.js');
            const options = {
                ...combinedOptions,
                seed: 0x12345
            };

            const firstObfuscation: string = JavaScriptObfuscator.obfuscate(code, options).getObfuscatedCode();
            const secondObfuscation: string = JavaScriptObfuscator.obfuscate(code, options).getObfuscatedCode();

            assert.equal(firstObfuscation, secondObfuscation);
            assert.equal(evaluateAndSerialize(firstObfuscation), result.baseline);
        });
    });

    describe('Variant #7: threshold boundaries of the combination', () => {
        const code: string = readFileAsString(__dirname + '/fixtures/basic-combination.js');

        it('should not inject dead code or flatten anything when both thresholds are `0`', () => {
            const obfuscatedCode: string = JavaScriptObfuscator.obfuscate(code, {
                ...combinedOptions,
                controlFlowFlatteningThreshold: 0,
                deadCodeInjectionThreshold: 0
            }).getObfuscatedCode();

            assert.notMatch(obfuscatedCode, deadCodeIfElseRegExp);
            assert.notMatch(obfuscatedCode, controlFlowSwitchRegExp);
            assert.equal(evaluateAndSerialize(obfuscatedCode), evaluateAndSerialize(code));
        });

        it('should keep behavior correct when only dead-code injection is enabled', () => {
            const obfuscatedCode: string = JavaScriptObfuscator.obfuscate(code, {
                ...combinedOptions,
                controlFlowFlatteningThreshold: 0
            }).getObfuscatedCode();

            assert.match(obfuscatedCode, deadCodeIfElseRegExp);
            assert.notMatch(obfuscatedCode, controlFlowSwitchRegExp);
            assert.equal(evaluateAndSerialize(obfuscatedCode), evaluateAndSerialize(code));
        });

        it('should keep behavior correct when only control flow flattening is enabled', () => {
            const obfuscatedCode: string = JavaScriptObfuscator.obfuscate(code, {
                ...combinedOptions,
                deadCodeInjectionThreshold: 0
            }).getObfuscatedCode();

            assert.notMatch(obfuscatedCode, deadCodeIfElseRegExp);
            assert.match(obfuscatedCode, controlFlowSwitchRegExp);
            assert.equal(evaluateAndSerialize(obfuscatedCode), evaluateAndSerialize(code));
        });
    });
});
