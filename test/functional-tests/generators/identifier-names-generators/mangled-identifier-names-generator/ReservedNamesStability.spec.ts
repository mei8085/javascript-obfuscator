import 'reflect-metadata';

import { assert } from 'chai';
import * as vm from 'vm';

import { ServiceIdentifiers } from '../../../../../src/container/ServiceIdentifiers';
import { InversifyContainerFacade } from '../../../../../src/container/InversifyContainerFacade';

import { IIdentifierNamesGenerator } from '../../../../../src/interfaces/generators/identifier-names-generators/IIdentifierNamesGenerator';

import { IdentifierNamesGenerator } from '../../../../../src/enums/generators/identifier-names-generators/IdentifierNamesGenerator';
import { NO_ADDITIONAL_NODES_PRESET } from '../../../../../src/options/presets/NoCustomNodes';
import { JavaScriptObfuscator } from '../../../../../src/JavaScriptObfuscatorFacade';

import { reservedIdentifierNames } from '../../../../../src/constants/ReservedIdentifierNames';
import { reservedJavaScriptIdentifierNames } from '../../../../../src/constants/ReservedJavaScriptIdentifierNames';
import { TIdentifierNamesCache } from '../../../../../src/types/TIdentifierNamesCache';

// acorn ships without bundled type declarations in this project; keep the walker untyped.
const acorn: any = require('acorn');
const estraverse: any = require('@javascript-obfuscator/estraverse');

const blockedExactNames: Set<string> = new Set([
    ...reservedIdentifierNames,
    ...reservedJavaScriptIdentifierNames
]);

const reservedPatternsMatrix: string[][] = [
    [],
    ['b'],
    ['b', 'c'],
    ['[b|c|d|e|f]'],
    ['^a$'],
    ['^[a-z]$'],
    ['a.*'],
    ['^_'],
    ['[0-9]'],
    ['(a|b|c)$'],
    ['^g[0-9]+$'],
    ['cache', 'stable']
];

const stabilityFixtureCode: string = `
var stabilitySum = 0;
var stabilityValues = [];

for (var stabilityIndex = 0; stabilityIndex < 20; stabilityIndex++) {
    var stabilityValue = stabilityIndex * 3 + 1;
    stabilitySum += stabilityValue;
    stabilityValues.push(stabilityValue);
}

function stabilityAdd(stabilityA, stabilityB) {
    var stabilityLocal = stabilityA + stabilityB;
    return stabilityLocal;
}

function stabilityNested(stabilityBase) {
    var stabilityAcc = stabilityBase;

    for (var stabilityLoop = 0; stabilityLoop < 10; stabilityLoop++) {
        var stabilityStep = stabilityLoop + 1;
        stabilityAcc = stabilityAdd(stabilityAcc, stabilityStep);
    }

    return stabilityAcc;
}

stabilitySum += stabilityAdd(10, 20);
stabilitySum += stabilityNested(5);

globalThis.__reservedNamesStabilityResult = stabilitySum;
`;

/**
 * Runs code in a fresh VM context and returns the checksum written by the fixture.
 *
 * @param {string} code
 * @returns {unknown}
 */
const runInVmSandbox = (code: string): unknown => {
    const sandbox: Record<string, unknown> = { console };

    sandbox.globalThis = sandbox;

    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'stability-fixture.js', timeout: 10000 });

    return sandbox.__reservedNamesStabilityResult;
};

/**
 * Collects every identifier name occurring in the source (original names that are
 * intentionally preserved by `reservedNames`).
 *
 * @param {string} code
 * @returns {Set<string>}
 */
const collectOriginalIdentifierNames = (code: string): Set<string> => {
    const ast: any = acorn.parse(code, {
        ecmaVersion: 'latest',
        sourceType: 'script',
        allowReturnOutsideFunction: true
    });
    const names: Set<string> = new Set();

    estraverse.traverse(ast, {
        enter(node: any): void {
            if (node && node.type === 'Identifier') {
                names.add(node.name);
            }
        }
    });

    return names;
};

/**
 * Walks the obfuscated AST and returns identifiers that look like freshly generated
 * binding names but violate the current avoidance rules. Non-computed property keys
 * and member-access properties are excluded because the identifier renamer does not
 * touch them.
 *
 * @param {string} code
 * @param {Set<string>} originalNames
 * @param {string[]} reservedNames
 * @returns {string[]}
 */
const findForbiddenGeneratedIdentifiers = (
    code: string,
    originalNames: Set<string>,
    reservedNames: string[]
): string[] => {
    const ast: any = acorn.parse(code, {
        ecmaVersion: 'latest',
        sourceType: 'script',
        allowReturnOutsideFunction: true
    });
    const regexps: RegExp[] = reservedNames.map((pattern: string) => new RegExp(pattern));
    const violations: string[] = [];

    const walk = (node: any, parent: any): void => {
        if (!node || typeof node !== 'object') {
            return;
        }

        if (node.type === 'Identifier') {
            const isNonComputedPropertyKey: boolean =
                parent &&
                parent.type === 'Property' &&
                parent.key === node &&
                !parent.computed;
            const isNonComputedMemberProperty: boolean =
                parent &&
                parent.type === 'MemberExpression' &&
                parent.property === node &&
                !parent.computed;

            if (!isNonComputedPropertyKey && !isNonComputedMemberProperty) {
                const name: string = node.name;

                // Original identifiers matching `reservedNames` are intentionally kept.
                if (originalNames.has(name)) {
                    return;
                }

                if (blockedExactNames.has(name)) {
                    violations.push(`generated identifier ${JSON.stringify(name)} is a reserved word`);
                }

                for (const regexp of regexps) {
                    if (regexp.test(name)) {
                        violations.push(
                            `generated identifier ${JSON.stringify(name)} matches reservedNames pattern ${regexp}`
                        );
                        break;
                    }
                }
            }
        }

        for (const key of Object.keys(node)) {
            if (key === 'parent') {
                continue;
            }

            const value: unknown = node[key];

            if (Array.isArray(value)) {
                value.forEach((child: unknown) => {
                    if (child && typeof child === 'object') {
                        walk(child, node);
                    }
                });
            } else if (value && typeof value === 'object' && (<any>value).type) {
                walk(value, node);
            }
        }
    };

    walk(ast, null);

    return violations;
};

/**
 * Parses code as `var <name>;` to verify that a generated string is a legal
 * JavaScript identifier.
 *
 * @param {string} name
 * @returns {boolean}
 */
const isLegalIdentifierName = (name: string): boolean => {
    try {
        const ast: any = acorn.parse(`var ${name};`, { ecmaVersion: 'latest' });

        return ast.body[0].declarations[0].id.name === name;
    } catch {
        return false;
    }
};

describe('Mangled identifier names stable reserved-name avoidance', function () {
    this.timeout(60000);

    describe('generator invariants across patterns, seeds and scopes', () => {
        const scopeFixtureCode: string = `
            var globalOne = 1;
            function outer(outerParam) {
                var outerLocal = 2;
                function inner(innerParam) {
                    var innerLocal = 3;
                }
                return outerLocal + innerParam;
            }
            function sibling(siblingParam) {
                return siblingParam;
            }
        `;

        const buildScopeNodes = (): { programNode: any; functionNodes: any[] } => {
            const programNode: any = acorn.parse(scopeFixtureCode, { ecmaVersion: 'latest', sourceType: 'script' });

            estraverse.traverse(programNode, {
                enter(node: any, parentNode: any): void {
                    if (parentNode) {
                        node.parentNode = parentNode;
                    }
                }
            });
            programNode.parentNode = programNode;

            const functionNodes: any[] = [];

            estraverse.traverse(programNode, {
                enter(node: any): void {
                    if (
                        node.type === 'FunctionDeclaration' ||
                        node.type === 'FunctionExpression' ||
                        node.type === 'ArrowFunctionExpression'
                    ) {
                        functionNodes.push(node);
                    }
                }
            });

            return { programNode, functionNodes };
        };

        const { programNode, functionNodes } = buildScopeNodes();

        for (const generatorName of [
            IdentifierNamesGenerator.MangledIdentifierNamesGenerator,
            IdentifierNamesGenerator.MangledShuffledIdentifierNamesGenerator
        ]) {
            for (const seed of [11, 22]) {
                for (const patterns of reservedPatternsMatrix) {
                    it(`[${generatorName}] seed=${seed} patterns=${JSON.stringify(patterns)}: every generated name avoids reserved rules, keywords and scope duplicates`, () => {
                        const containerFacade: InversifyContainerFacade = new InversifyContainerFacade();

                        containerFacade.load('', '', {
                            identifierNamesGenerator: generatorName,
                            seed,
                            reservedNames: patterns
                        } as any);

                        const generator: IIdentifierNamesGenerator = containerFacade.getNamed<IIdentifierNamesGenerator>(
                            ServiceIdentifiers.IIdentifierNamesGenerator,
                            generatorName
                        );

                        // Mimic VariablePreserveTransformer: original declared names are occupied.
                        generator.preserveName('globalOne');
                        for (const functionNode of functionNodes) {
                            generator.preserveNameForLexicalScope('outerParam', functionNode);
                            generator.preserveNameForLexicalScope('outerLocal', functionNode);
                        }

                        const assertName = (name: string, context: string, scopeKey: object | null): void => {
                            assert.isTrue(isLegalIdentifierName(name), `${context}: illegal identifier ${JSON.stringify(name)}`);
                            assert.isFalse(
                                blockedExactNames.has(name),
                                `${context}: ${JSON.stringify(name)} is a reserved word`
                            );

                            for (const pattern of patterns) {
                                assert.isFalse(
                                    new RegExp(pattern).test(name),
                                    `${context}: ${JSON.stringify(name)} matches reservedNames ${pattern}`
                                );
                            }

                            if (scopeKey) {
                                const list: string[] = <string[]>(scopeGeneratedNames.get(scopeKey) ?? []);

                                assert.isFalse(list.includes(name), `${context}: duplicate name ${JSON.stringify(name)} in scope`);
                                list.push(name);
                                scopeGeneratedNames.set(scopeKey, list);
                            }
                        };

                        const scopeGeneratedNames: Map<object, string[]> = new Map();

                        for (let i = 0; i < 40; i++) {
                            assertName(generator.generateForGlobalScope(), `global#${i}`, null);
                        }

                        functionNodes.forEach((functionNode: any, scopeIndex: number) => {
                            for (let i = 0; i < 16; i++) {
                                assertName(
                                    generator.generateForLexicalScope(functionNode),
                                    `function-scope#${scopeIndex}#${i}`,
                                    functionNode
                                );
                            }
                        });

                        for (let i = 0; i < 12; i++) {
                            assertName(generator.generateNext(), `next#${i}`, null);
                        }

                        for (let i = 0; i < 6; i++) {
                            assertName(generator.generateForLabel(`label-${i % 2}`), `label#${i}`, null);
                        }

                        // The Program node itself is a global-scope entry point.
                        assertName(generator.generate(programNode), 'generate(program)', null);
                    });
                }
            }
        }

        it('plain mangled generator keeps stable sequential avoidance with simple reserved strings', () => {
            const containerFacade: InversifyContainerFacade = new InversifyContainerFacade();

            containerFacade.load('', '', {
                identifierNamesGenerator: IdentifierNamesGenerator.MangledIdentifierNamesGenerator,
                reservedNames: ['b', 'c']
            } as any);

            const generator: IIdentifierNamesGenerator = containerFacade.getNamed<IIdentifierNamesGenerator>(
                ServiceIdentifiers.IIdentifierNamesGenerator,
                IdentifierNamesGenerator.MangledIdentifierNamesGenerator
            );

            assert.equal(generator.generateForGlobalScope(), 'a');
            assert.equal(generator.generateForGlobalScope(), 'd');
        });

        it('mangled-shuffled sequences are deterministic for a fixed non-zero seed and isolated per seed', () => {
            const generateSequence = (seed: number): string[] => {
                const containerFacade: InversifyContainerFacade = new InversifyContainerFacade();

                containerFacade.load('', '', {
                    identifierNamesGenerator: IdentifierNamesGenerator.MangledShuffledIdentifierNamesGenerator,
                    seed
                } as any);

                const generator: IIdentifierNamesGenerator = containerFacade.getNamed<IIdentifierNamesGenerator>(
                    ServiceIdentifiers.IIdentifierNamesGenerator,
                    IdentifierNamesGenerator.MangledShuffledIdentifierNamesGenerator
                );

                return Array.from({ length: 48 }, () => generator.generateNext());
            };

            const firstRun: string[] = generateSequence(12345);
            const secondRun: string[] = generateSequence(12345);
            const otherSeedRun: string[] = generateSequence(12346);

            assert.deepEqual(firstRun, secondRun);
            assert.notDeepEqual(firstRun, otherSeedRun);
        });
    });

    describe('end-to-end obfuscation preserves behavior and avoids reserved names', () => {
        const expectedResult: unknown = runInVmSandbox(stabilityFixtureCode);
        const originalNames: Set<string> = collectOriginalIdentifierNames(stabilityFixtureCode);

        for (const generatorName of [
            IdentifierNamesGenerator.MangledIdentifierNamesGenerator,
            IdentifierNamesGenerator.MangledShuffledIdentifierNamesGenerator
        ]) {
            for (const seed of [101, 202, 303]) {
                for (const patterns of [
                    [],
                    ['b'],
                    ['[b|c|d|e|f]'],
                    ['^a$'],
                    ['[0-9]'],
                    ['cache', 'stable']
                ]) {
                    it(`e2e [${generatorName}] seed=${seed} patterns=${JSON.stringify(patterns)}: code stays executable and generated names obey reserved rules`, () => {
                        const obfuscatedCode: string = JavaScriptObfuscator.obfuscate(stabilityFixtureCode, {
                            ...NO_ADDITIONAL_NODES_PRESET,
                            identifierNamesGenerator: generatorName,
                            seed,
                            renameGlobals: true,
                            reservedNames: patterns
                        }).getObfuscatedCode();

                        // The output must remain parseable.
                        assert.doesNotThrow(() =>
                            acorn.parse(obfuscatedCode, { ecmaVersion: 'latest', sourceType: 'script' })
                        );

                        // Scope references and runtime behavior must be preserved across seeds.
                        const actualResult: unknown = runInVmSandbox(obfuscatedCode);
                        assert.strictEqual(actualResult, expectedResult);

                        // No freshly generated binding identifier may match reserved rules / keywords.
                        const violations: string[] = findForbiddenGeneratedIdentifiers(
                            obfuscatedCode,
                            originalNames,
                            patterns
                        );

                        assert.deepEqual(violations, []);
                    });
                }
            }
        }
    });

    describe('identifier names cache reuse with reserved names', () => {
        it('reuses cached global names across two obfuscations while honoring reserved originals', () => {
            const fileOneCode: string = `
                var cacheSharedValue = 11;
                function cacheSharedAdd(x) {
                    return x + cacheSharedValue;
                }
                globalThis.__cacheFileOneReady = true;
            `;

            const initialCache: TIdentifierNamesCache = {
                globalIdentifiers: {},
                propertyIdentifiers: {}
            };

            const firstResult = JavaScriptObfuscator.obfuscate(fileOneCode, {
                ...NO_ADDITIONAL_NODES_PRESET,
                identifierNamesGenerator: IdentifierNamesGenerator.MangledIdentifierNamesGenerator,
                seed: 11,
                renameGlobals: true,
                reservedNames: ['cacheSharedAdd'],
                identifierNamesCache: initialCache
            });

            const cacheAfterFirst: TIdentifierNamesCache = firstResult.getIdentifierNamesCache();

            assert.isNotNull(cacheAfterFirst);

            const globalIdentifiersAfterFirst: NonNullable<TIdentifierNamesCache>['globalIdentifiers'] =
                cacheAfterFirst?.globalIdentifiers ?? {};

            assert.property(globalIdentifiersAfterFirst, 'cacheSharedValue');
            assert.notProperty(globalIdentifiersAfterFirst, 'cacheSharedAdd');

            const fileTwoCode: string = `globalThis.__cacheReuseResult = cacheSharedAdd(10) + cacheSharedValue;`;

            const secondResult = JavaScriptObfuscator.obfuscate(fileTwoCode, {
                ...NO_ADDITIONAL_NODES_PRESET,
                identifierNamesGenerator: IdentifierNamesGenerator.MangledIdentifierNamesGenerator,
                seed: 11,
                renameGlobals: false,
                reservedNames: ['cacheSharedAdd'],
                identifierNamesCache: cacheAfterFirst ?? initialCache
            });

            const sandbox: Record<string, unknown> = { console };

            sandbox.globalThis = sandbox;
            vm.createContext(sandbox);

            vm.runInContext(firstResult.getObfuscatedCode(), sandbox, { filename: 'cache-file-one.js' });
            vm.runInContext(secondResult.getObfuscatedCode(), sandbox, { filename: 'cache-file-two.js' });

            // cacheSharedAdd stays the reserved original: 10 + 11 = 21;
            // cacheSharedValue is reused from the cache as the renamed global `a`: +11 = 32.
            assert.strictEqual(sandbox.__cacheReuseResult, 32);
        });
    });
});
