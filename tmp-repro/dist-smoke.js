/* Smoke test against the built Node bundle dist/index.js (plain Node, no ts-node). */
const assert = require('assert');
const vm = require('vm');
const path = require('path');

const JSO = require(path.resolve(__dirname, '..', 'dist', 'index.js'));
const Obfuscator = JSO.JavaScriptObfuscator || JSO.default || JSO;

const code = `
var sum = 0;
for (var i = 0; i < 12; i++) { sum += i * 2 + 1; }
function add(a, b) { return a + b; }
sum += add(3, 4);
function outer(x) {
  var acc = x;
  function inner(y) { return acc + y; }
  return inner(10);
}
sum += outer(5);
globalThis.__distSmokeResult = sum;
`;

function run(codeToRun) {
    const sandbox = { console };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(codeToRun, sandbox, { timeout: 10000 });
    return sandbox.__distSmokeResult;
}

const expected = run(code);
console.log('expected checksum:', expected);

// 1) mangled + restrictive but satisfiable reserved patterns, several seeds
for (const seed of [1, 2, 3]) {
    const out = Obfuscator.obfuscate(code, {
        compact: true,
        seed,
        renameGlobals: true,
        identifierNamesGenerator: 'mangled',
        reservedNames: ['b', '[b|c|d|e|f]', '^[a-z]$', '[0-9]'],
        stringArray: false,
        controlFlowFlattening: false,
        deadCodeInjection: false,
        simplify: false
    }).getObfuscatedCode();

    const actual = run(out);
    assert.strictEqual(actual, expected, `mangled seed ${seed} result mismatch`);

    // crude avoidance check on non-property identifiers via regex token scan is hard;
    // rely on runtime correctness + the ts spec for exhaustive scans.
    assert.ok(out.length > 0);
    console.log(`mangled seed ${seed}: ok, output ${out.length} chars`);
}

// 2) mangled-shuffled: same seed+code must be reproducible in the bundled artifact
const opts = {
    compact: true,
    seed: 777,
    renameGlobals: true,
    identifierNamesGenerator: 'mangled-shuffled',
    reservedNames: ['cache', 'stable'],
    stringArray: false,
    controlFlowFlattening: false,
    deadCodeInjection: false,
    simplify: false
};
const outA = Obfuscator.obfuscate(code, opts).getObfuscatedCode();
const outB = Obfuscator.obfuscate(code, opts).getObfuscatedCode();
assert.strictEqual(outA, outB, 'shuffled output must be deterministic for same seed+source');
assert.strictEqual(run(outA), expected);
console.log('mangled-shuffled determinism + runtime: ok');

const outC = Obfuscator.obfuscate(code, { ...opts, seed: 778 }).getObfuscatedCode();
assert.notStrictEqual(outC, outA, 'different seed must change shuffled output');
assert.strictEqual(run(outC), expected);
console.log('mangled-shuffled different seed: ok');

// 3) cache reuse through the built bundle
const file1 = `var dcValue = 11; function dcAdd(x){ return x + dcValue; }`;
const r1 = Obfuscator.obfuscate(file1, {
    compact: true, seed: 5, renameGlobals: true,
    identifierNamesGenerator: 'mangled',
    reservedNames: ['dcAdd'],
    identifierNamesCache: { globalIdentifiers: {}, propertyIdentifiers: {} },
    stringArray: false
});
const cache = r1.getIdentifierNamesCache();
console.log('bundle cache:', JSON.stringify(cache));
const file2 = `globalThis.__distCache = dcAdd(10) + dcValue;`;
const r2 = Obfuscator.obfuscate(file2, {
    compact: true, seed: 5, renameGlobals: false,
    identifierNamesGenerator: 'mangled',
    reservedNames: ['dcAdd'],
    identifierNamesCache: cache,
    stringArray: false
});
const sandbox = { console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(r1.getObfuscatedCode(), sandbox);
vm.runInContext(r2.getObfuscatedCode(), sandbox);
assert.strictEqual(sandbox.__distCache, 32);
console.log('dist cache reuse: ok (32)');

console.log('DIST SMOKE PASSED');
