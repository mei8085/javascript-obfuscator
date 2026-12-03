/**
 * Complete list of ECMAScript reserved words and strict-mode future reserved words.
 *
 * Mangled identifiers are emitted as binding names (variable / function / parameter
 * identifiers), so a generated name must never be exactly a reserved word or a
 * reserved literal — otherwise the generated code can be invalid or its meaning
 * can change.
 *
 * The list is intentionally separate from {@link reservedIdentifierNames}, which
 * contains the smaller historical set of short words and well-known global object
 * names (`Set`, `Map`, `Date`, ...) that the mangled generator additionally avoids.
 */
export const reservedJavaScriptIdentifierNames: string[] = [
    // ECMAScript reserved words
    'await',
    'break',
    'case',
    'catch',
    'class',
    'const',
    'continue',
    'debugger',
    'default',
    'delete',
    'do',
    'else',
    'export',
    'extends',
    'finally',
    'for',
    'function',
    'if',
    'import',
    'in',
    'instanceof',
    'new',
    'return',
    'super',
    'switch',
    'this',
    'throw',
    'try',
    'typeof',
    'var',
    'void',
    'while',
    'with',
    'yield',

    // Reserved literals that cannot be used as binding identifiers
    'false',
    'null',
    'true',

    // Strict mode / future reserved words
    'enum',
    'let',
    'static',
    'implements',
    'interface',
    'package',
    'private',
    'protected',
    'public',

    // Additional Java-style future reserved words from the ECMAScript specification
    'abstract',
    'boolean',
    'byte',
    'char',
    'double',
    'final',
    'float',
    'goto',
    'int',
    'long',
    'native',
    'short',
    'synchronized',
    'transient',
    'volatile'
];
