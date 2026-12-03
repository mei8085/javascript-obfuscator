/* Generator-level invariant fuzz for mangled / mangled-shuffled name generation. */
import 'reflect-metadata';

import * as acorn from 'acorn';
import * as estraverse from '@javascript-obfuscator/estraverse';

import { InversifyContainerFacade } from '../src/container/InversifyContainerFacade';
import { ServiceIdentifiers } from '../src/container/ServiceIdentifiers';
import { IdentifierNamesGenerator } from '../src/enums/generators/identifier-names-generators/IdentifierNamesGenerator';
import { IIdentifierNamesGenerator } from '../src/interfaces/generators/identifier-names-generators/IIdentifierNamesGenerator';
import { TNodeWithLexicalScope } from '../src/types/node/TNodeWithLexicalScope';
import { NodeGuards } from '../src/node/NodeGuards';

const CODE = `
var globalA = 1;
var globalB = 2;
var keepGlobal = 3;
function outer(outerParam) {
  var outerLocal = 1;
  var shared = 2;
  function middle(middleParam) {
    var middleLocal = 3;
    function inner(innerParam) {
      var innerLocal = 4;
      let blockLet = 5;
      {
        let bareBlock = 6;
        const bareConst = 7;
        for (let forVar = 0; forVar < 3; forVar++) {
          let loopLocal = forVar;
        }
      }
      return innerLocal + blockLet;
    }
    return middleLocal + inner(1);
  }
  return outerLocal + middle(2);
}
function sibling(sibParam) {
  var sibLocal = 9;
  return sibLocal + sibParam;
}
if (true) {
  let ifBlock = 10;
}
`;

const patternsList: string[][] = [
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
    ['^g[0-9]+$'],
    ['global', 'outer', 'inner'],
    ['reserved'],
    ['\\bset\\b'],
    ['^[a-m]$'],
    ['[A-Za-z0-9_]'], // matches every legal identifier char -> impossible to avoid via regex
];

const KEYWORDS = new Set([
    'break','case','catch','class','const','continue','debugger','default','delete','do','else','export','extends',
    'finally','for','function','if','import','in','instanceof','new','return','super','switch','this','throw','try',
    'typeof','var','void','while','with','yield','let','static','enum','await','async','null','true','false',
]);

function isValidJsIdentifier(name: string): boolean {
    try {
        const ast = acorn.parse(`var ${name};`, { ecmaVersion: 'latest' }) as any;
        const decl = ast.body[0].declarations[0];
        return decl.id.type === 'Identifier' && decl.id.name === name;
    } catch {
        return false;
    }
}

interface ScopeInfo {
    node: TNodeWithLexicalScope;
    kind: 'program' | 'function' | 'block';
    depth: number;
}

function collectScopes(code: string): { program: any; scopes: ScopeInfo[]; declaredNames: Map<any, string[]> } {
    const program = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script' }) as any;
    estraverse.traverse(program, {
        enter(node: any, parent: any) {
            if (parent) node.parentNode = parent;
        }
    });
    // Mimic NodeUtils.parentizeNode: root gets parentNode = itself
    program.parentNode = program;

    const scopes: ScopeInfo[] = [];
    const declaredNames = new Map<any, string[]>();

    const nearestScopeNode = (node: any): any => {
        let cur = node;
        while (cur) {
            if (NodeGuards.isProgramNode(cur) || NodeGuards.isFunctionNode(cur) || NodeGuards.isBlockStatementNode(cur)) {
                return cur;
            }
            cur = cur.parentNode;
        }
        return program;
    };

    // collect scope nodes in traversal order (program first)
    estraverse.traverse(program, {
        enter(node: any) {
            if (NodeGuards.isProgramNode(node)) scopes.push({ node, kind: 'program', depth: 0 });
            else if (NodeGuards.isFunctionNode(node)) scopes.push({ node, kind: 'function', depth: 0 });
            else if (NodeGuards.isBlockStatementNode(node)) scopes.push({ node, kind: 'block', depth: 0 });
        }
    });

    // collect declared names per nearest scope
    estraverse.traverse(program, {
        enter(node: any) {
            const add = (id: any) => {
                if (!id || id.type !== 'Identifier') return;
                const scopeNode = nearestScopeNode(id);
                if (!declaredNames.has(scopeNode)) declaredNames.set(scopeNode, []);
                declaredNames.get(scopeNode)!.push(id.name);
            };
            if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') add(node.id);
            if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
                if (node.id) add(node.id);
                for (const p of node.params) {
                    if (p.type === 'Identifier') add(p);
                    else if (p.type === 'AssignmentPattern' && p.left.type === 'Identifier') add(p.left);
                }
            }
            if (node.type === 'CatchClause' && node.param && node.param.type === 'Identifier') add(node.param);
        }
    });

    return { program, scopes, declaredNames };
}

let failures: string[] = [];
let checks = 0;
let exhaustionCount = 0;

function runConfig(genEnum: string, seed: number, patterns: string[], prefix: string): void {
    const container = new InversifyContainerFacade();
    container.load('', '', {
        identifierNamesGenerator: genEnum,
        seed,
        reservedNames: patterns,
        identifiersPrefix: prefix,
    } as any);
    const gen: IIdentifierNamesGenerator = container.getNamed<IIdentifierNamesGenerator>(
        ServiceIdentifiers.IIdentifierNamesGenerator,
        genEnum as any
    );

    const { scopes, declaredNames } = collectScopes(CODE);

    // Phase 1: mimic VariablePreserveTransformer — preserve every original declared name
    for (const [scopeNode, names] of declaredNames) {
        const isProgram = NodeGuards.isProgramNode(scopeNode);
        for (const name of names) {
            if (isProgram) gen.preserveName(name);
            else gen.preserveNameForLexicalScope(name, scopeNode);
        }
    }

    const returnedByScope = new Map<any, string[]>();
    const allReturned: string[] = [];

    const assertName = (name: string, scopeNode: any, ctx: string) => {
        checks++;
        if (!isValidJsIdentifier(name)) {
            failures.push(`[ID] ${ctx}: returned name is not a valid JS identifier: ${JSON.stringify(name)} (gen=${genEnum} seed=${seed} pat=${JSON.stringify(patterns)} prefix=${JSON.stringify(prefix)})`);
        }
        if (KEYWORDS.has(name) || KEYWORDS.has(name.replace(prefix, ''))) {
            failures.push(`[KW] ${ctx}: name is keyword: ${name}`);
        }
        for (const p of patterns) {
            let re: RegExp;
            try { re = new RegExp(p); } catch { continue; }
            if (re.exec(name)) {
                failures.push(`[RESERVED] ${ctx}: ${JSON.stringify(name)} matches reserved pattern ${JSON.stringify(p)} (gen=${genEnum} seed=${seed})`);
                break;
            }
        }
        // Note: the returned name has already been preserved by the generator,
        // so predicate re-checks would correctly report it as unavailable.
        // Collision/uniqueness is tracked by the caller via returnedByScope.
        allReturned.push(name);
    };

    try {
        // Phase 2: mimic ScopeIdentifiersTransformer depth-first per scope
        for (const scope of scopes) {
            const names = declaredNames.get(scope.node) ?? [];
            // generate one new name per declared variable in this scope (plus extras to stress)
            const count = Math.max(names.length, 3);
            for (let i = 0; i < count; i++) {
                let name: string;
                if (scope.kind === 'program') {
                    name = gen.generateForGlobalScope();
                } else {
                    name = gen.generateForLexicalScope(scope.node);
                }
                assertName(name, scope.kind === 'program' ? null : scope.node, `gen ${scope.kind}#${scopes.indexOf(scope)} var#${i}`);
                const list = returnedByScope.get(scope.node) ?? [];
                if (list.includes(name)) {
                    failures.push(`[DUP-SCOPE] duplicate generated name ${JSON.stringify(name)} within same scope ${scope.kind} (gen=${genEnum} seed=${seed} pat=${JSON.stringify(patterns)})`);
                }
                list.push(name);
                returnedByScope.set(scope.node, list);
            }
        }

        // Phase 3: late global generation (string array / control flow storage)
        const lateName = gen.generateForGlobalScope();
        assertName(lateName, null, 'late-global');

        // labels
        for (let i = 0; i < 5; i++) {
            const labelName = gen.generateForLabel('myLabel');
            assertName(labelName, null, `label#${i}`);
        }
        // generateNext directly
        for (let i = 0; i < 10; i++) {
            const n = gen.generateNext();
            assertName(n, null, `next#${i}`);
        }
    } catch (e) {
        const msg = (e as Error).message;
        if (msg.includes('Unable to generate a valid identifier name')) {
            exhaustionCount++;
        } else {
            failures.push(`[THROW] gen=${genEnum} seed=${seed} pat=${JSON.stringify(patterns)} prefix=${JSON.stringify(prefix)}: ${msg}`);
        }
    }
}

for (const genEnum of [IdentifierNamesGenerator.MangledIdentifierNamesGenerator, IdentifierNamesGenerator.MangledShuffledIdentifierNamesGenerator]) {
    for (const seed of [0, 1, 7, 42, 2024]) {
        for (const patterns of patternsList) {
            for (const prefix of ['', 'a', '_']) {
                runConfig(genEnum, seed, patterns, prefix);
            }
        }
    }
}

// Determinism check for plain mangled: same config twice must yield identical sequences
{
    const mk = () => {
        const c = new InversifyContainerFacade();
        c.load('', '', { identifierNamesGenerator: IdentifierNamesGenerator.MangledIdentifierNamesGenerator, reservedNames: ['b', 'c'], seed: 3 } as any);
        return c.getNamed<IIdentifierNamesGenerator>(ServiceIdentifiers.IIdentifierNamesGenerator, IdentifierNamesGenerator.MangledIdentifierNamesGenerator);
    };
    const g1 = mk(); const g2 = mk();
    const seq1 = Array.from({ length: 200 }, () => g1.generateForGlobalScope());
    const seq2 = Array.from({ length: 200 }, () => g2.generateForGlobalScope());
    if (JSON.stringify(seq1) !== JSON.stringify(seq2)) {
        failures.push('[DETERMINISM] plain mangled sequences differ across containers with same options');
    }
    checks += 200;
}

console.log(`generator fuzz checks executed: ${checks}; expected exhaustion throws: ${exhaustionCount}`);
if (failures.length) {
    console.log(`\nFAILURES (${failures.length}):`);
    for (const f of failures.slice(0, 80)) console.log(' - ' + f);
    process.exit(1);
}
console.log('GENERATOR FUZZ PASSED');
