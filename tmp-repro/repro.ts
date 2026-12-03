/* Repro / invariant harness for mangled identifier generation + reservedNames.
 * Run: npx ts-node --transpile-only tmp-repro/repro.ts
 */
import * as vm from 'vm';
import * as acorn from 'acorn';

import { JavaScriptObfuscator } from '../src/JavaScriptObfuscatorFacade';
import { NO_ADDITIONAL_NODES_PRESET } from '../src/options/presets/NoCustomNodes';
import { IdentifierNamesGenerator } from '../src/enums/generators/identifier-names-generators/IdentifierNamesGenerator';

interface ICase {
    label: string;
    code: string;
    options: Record<string, unknown>;
}

const reservedPatterns: string[][] = [
    [],
    ['b'],
    ['b', 'c'],
    ['[b|c|d|e|f]'],
    ['^a$'],
    ['^[a-z]$'],
    ['[a-z]'],
    ['^[A-Z]'],
    ['a.*'],
    ['^_'],
    ['^\\$'],
    ['(a|b|c)$'],
    ['[0-9]'],
    ['^aa'],
    ['foo', 'bar'],
    ['^g[0-9]+$'],
    ['reserved'],
    ['\\bset\\b'],
    ['^(?!renameMeOnly$)'],
];

function buildCode(kind: 'flat' | 'nested' | 'blocks' | 'cache'): string {
    if (kind === 'flat') {
        const lines: string[] = [];
        lines.push('var result = 0;');
        for (let i = 0; i < 60; i++) {
            lines.push(`var g${i} = ${i + 1};`);
            lines.push(`result += g${i};`);
        }
        lines.push('function sum(a, b, c) { return a + b + c; }');
        lines.push('result += sum(1, 2, 3);');
        lines.push('globalThis.__result = result;');
        return lines.join('\n');
    }
    if (kind === 'nested') {
        const lines: string[] = [];
        lines.push('var result = 0;');
        lines.push('function outer(outerArg) {');
        lines.push('  var outerVar = outerArg + 1;');
        for (let i = 0; i < 40; i++) {
            lines.push(`  var ov${i} = ${i};`);
        }
        lines.push('  function middle(mArg) {');
        lines.push('    var middleVar = mArg;');
        for (let i = 0; i < 40; i++) {
            lines.push(`    var mv${i} = ${i + 100};`);
        }
        lines.push('    function inner(iArg) {');
        lines.push('      var innerVar = iArg;');
        for (let i = 0; i < 40; i++) {
            lines.push(`      var iv${i} = ${i + 200};`);
        }
        lines.push('      return innerVar + iv0 + iv39 + middleVar + ov0;');
        lines.push('    }');
        lines.push('    return middleVar + mv0 + mv39 + inner(7);');
        lines.push('  }');
        lines.push('  return outerVar + ov0 + ov39 + middle(3);');
        lines.push('}');
        lines.push('result += outer(10);');
        lines.push('globalThis.__result = result;');
        return lines.join('\n');
    }
    if (kind === 'blocks') {
        return [
            'var result = 0;',
            '{',
            '  let blockA = 1;',
            '  const blockB = 2;',
            '  for (let i = 0; i < 5; i++) {',
            '    let loopVar = i;',
            '    result += blockA + blockB + loopVar;',
            '  }',
            '  result += blockA + blockB;',
            '}',
            'if (true) {',
            '  let ifVar = 10;',
            '  result += ifVar;',
            '}',
            'try {',
            '  throw new Error("x");',
            '} catch (catchVar) {',
            '  result += catchVar.message.length;',
            '}',
            'globalThis.__result = result;',
        ].join('\n');
    }
    // cache: declares globals that a second file references through
    return [
        'var sharedGlobal = 42;',
        'function sharedFn(x) { return x + sharedGlobal; }',
        'globalThis.__sharedApi = { sharedGlobal, sharedFn };',
    ].join('\n');
}

function runCode(code: string): unknown {
    const sandbox: Record<string, unknown> = { globalThis: {}, console, Error, TypeError, Object, Array, Math, JSON };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'obfuscated.js', timeout: 10000 });
    return (sandbox as any).__result;
}

function parseCheck(code: string, label: string): string | null {
    try {
        acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true });
        return null;
    } catch (e) {
        return `${label}: PARSE ERROR: ${(e as Error).message}`;
    }
}

function scanGeneratedIdentifiers(code: string, patterns: string[]): string[] {
    // collect all Identifier nodes via acorn walk-ish: use acorn with locations then regex over tokens is hard;
    // simple approach: tokenize with acorn tokenizer? Use acorn.parse and walk manually.
    const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true });
    const bad: string[] = [];
    const regexes = patterns.map((p) => new RegExp(p));
    const keywords = new Set([
        'break','case','catch','class','const','continue','debugger','default','delete','do','else','export','extends',
        'finally','for','function','if','import','in','instanceof','new','return','super','switch','this','throw','try',
        'typeof','var','void','while','with','yield','let','static','enum','await','async','null','true','false','undefined',
        'arguments','eval','implements','interface','package','private','protected','public','yield','byte','char','double',
        'final','float','goto','int','long','native','short','synchronized','abstract','boolean','transient','volatile',
    ]);
    const walk = (node: any, parent: any) => {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'Identifier') {
            const name: string = node.name;
            // only flag identifiers that look like mangled generated names (ascii mangled alphabet) AND are not
            // property keys / member accesses (those are not renamed by identifier renamer)
            const isPropertyKey = parent && (parent.type === 'Property' && parent.key === node && !parent.computed);
            const isMemberProperty = parent && parent.type === 'MemberExpression' && parent.property === node && !parent.computed;
            if (!isPropertyKey && !isMemberProperty) {
                if (keywords.has(name)) bad.push(`keyword identifier: ${name}`);
                for (const re of regexes) {
                    if (re.exec(name)) {
                        bad.push(`reserved regex ${re} matches identifier ${name}`);
                        break;
                    }
                }
            }
        }
        for (const key of Object.keys(node)) {
            if (key === 'parent') continue;
            const value = node[key];
            if (Array.isArray(value)) value.forEach((v) => v && typeof v === 'object' && walk(v, node));
            else if (value && typeof value === 'object' && value.type) walk(value, node);
        }
    };
    walk(ast, null);
    return bad;
}

const failures: string[] = [];
let total = 0;

const generators = [
    IdentifierNamesGenerator.MangledIdentifierNamesGenerator,
    IdentifierNamesGenerator.MangledShuffledIdentifierNamesGenerator,
];

for (const gen of generators) {
    for (const seed of [0, 1, 2, 42, 12345, 999999]) {
        for (const patterns of reservedPatterns) {
            for (const kind of ['flat', 'nested', 'blocks'] as const) {
                total++;
                const code = buildCode(kind);
                const baseOptions: Record<string, unknown> = {
                    ...NO_ADDITIONAL_NODES_PRESET,
                    identifierNamesGenerator: gen,
                    seed,
                    compact: true,
                    reservedNames: patterns,
                    renameGlobals: true,
                    stringArray: false,
                    controlFlowFlattening: false,
                    deadCodeInjection: false,
                    simplify: false,
                };
                let obf: string;
                try {
                    obf = JavaScriptObfuscator.obfuscate(code, baseOptions as any).getObfuscatedCode();
                } catch (e) {
                    // all-match patterns are allowed to throw; record unexpected throws for others
                    if (patterns.length === 1 && patterns[0] === '^(?!renameMeOnly$)') {
                        continue;
                    }
                    failures.push(`[THROW] gen=${gen} seed=${seed} patterns=${JSON.stringify(patterns)} kind=${kind}: ${(e as Error).message}`);
                    continue;
                }
                const parseErr = parseCheck(obf, '');
                if (parseErr) { failures.push(parseErr + ` (gen=${gen} seed=${seed} pat=${JSON.stringify(patterns)} kind=${kind})`); continue; }
                // semantic check: compare with original result
                let expected: unknown;
                try { expected = runCode(code); } catch (e) { failures.push(`original run failed: ${(e as Error).message}`); continue; }
                let actual: unknown;
                try { actual = runCode(obf); } catch (e) {
                    failures.push(`[RUNTIME] gen=${gen} seed=${seed} pat=${JSON.stringify(patterns)} kind=${kind}: ${(e as Error).message}`);
                    continue;
                }
                if (actual !== expected) {
                    failures.push(`[RESULT] gen=${gen} seed=${seed} pat=${JSON.stringify(patterns)} kind=${kind}: expected ${expected} got ${actual}`);
                }
                // static avoidance scan (only when patterns are not the impossible all-match)
                const bad = scanGeneratedIdentifiers(obf, patterns);
                if (bad.length) {
                    failures.push(`[AVOID] gen=${gen} seed=${seed} pat=${JSON.stringify(patterns)} kind=${kind}: ${bad.slice(0, 5).join('; ')}`);
                }
            }
        }
    }
}

// Cache reuse scenario: two files sharing globals
{
    const cache: Record<string, unknown> = {};
    const file1 = buildCode('cache');
    const r1 = JavaScriptObfuscator.obfuscate(file1, {
        ...NO_ADDITIONAL_NODES_PRESET,
        identifierNamesGenerator: IdentifierNamesGenerator.MangledIdentifierNamesGenerator,
        seed: 7,
        compact: true,
        renameGlobals: true,
        identifierNamesCache: cache,
        reservedNames: ['sharedFn'],
    } as any);
    const cacheOut = r1.getIdentifierNamesCache();
    console.log('cache after file1:', JSON.stringify(cacheOut));
    const file2 = 'globalThis.__cacheResult = sharedFn(10) + sharedGlobal;';
    let obf2: string;
    try {
        const r2 = JavaScriptObfuscator.obfuscate(file2, {
            ...NO_ADDITIONAL_NODES_PRESET,
            identifierNamesGenerator: IdentifierNamesGenerator.MangledIdentifierNamesGenerator,
            seed: 7,
            compact: true,
            renameGlobals: false,
            identifierNamesCache: cacheOut,
            reservedNames: ['sharedFn'],
        } as any);
        obf2 = r2.getObfuscatedCode();
        console.log('file2 obfuscated:\n', obf2);
        // run file1 then file2 in same context
        const sandbox: Record<string, unknown> = { console, Error, TypeError, Object, Array, Math, JSON };
        sandbox.globalThis = sandbox;
        vm.createContext(sandbox);
        vm.runInContext(r1.getObfuscatedCode(), sandbox);
        vm.runInContext(obf2, sandbox);
        console.log('cache scenario __cacheResult =', (sandbox as any).__cacheResult, '(expected 42+10+42=94? sharedFn(10)=10+42=52; +sharedGlobal42 => 94)');
        if ((sandbox as any).__cacheResult !== 94) failures.push(`[CACHE] expected 94 got ${(sandbox as any).__cacheResult}`);
    } catch (e) {
        failures.push(`[CACHE] scenario threw: ${(e as Error).message}\n${(e as Error).stack}`);
    }
}

console.log(`\n=== ran ${total} obfuscation cases ===`);
if (failures.length) {
    console.log(`\nFAILURES (${failures.length}):`);
    for (const f of failures.slice(0, 60)) console.log(' - ' + f);
    process.exit(1);
} else {
    console.log('ALL INVARIANT CHECKS PASSED');
}
