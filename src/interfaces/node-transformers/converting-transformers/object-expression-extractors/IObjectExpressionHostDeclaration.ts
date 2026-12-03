import * as ESTree from 'estree';

/**
 * Result of the host variable declaration construction stage of the
 * `ObjectExpressionToVariableDeclarationExtractor`.
 *
 * The construction stage only builds detached AST nodes and does not mutate
 * the source AST. The insertion stage consumes this structure to place the
 * declaration next to the original host statement.
 */
export interface IObjectExpressionHostDeclaration {
    /**
     * Newly created variable declaration statement, e.g. `var _0xabc123 = { ... }`
     */
    hostStatement: ESTree.VariableDeclaration;

    /**
     * Identifier node of the newly created variable declarator,
     * used as a replacement of the original object expression node
     */
    hostIdentifierNode: ESTree.Identifier;

    /**
     * Object expression node moved into the newly created variable declarator
     * and passed to the next extractor in the pipeline
     */
    objectExpressionNode: ESTree.ObjectExpression;
}
