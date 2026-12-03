import * as ESTree from 'estree';

/**
 * Result of a single object expression extractor.
 *
 * The extractors of the object expression keys transformation pipeline
 * communicate only through this structure. Each extractor takes the object
 * expression and its host statement from the previous result and returns the
 * nodes the next extractor has to work with.
 */
export interface IObjectExpressionExtractorResult {
    /**
     * Node that has to replace the object expression node the extractor
     * received. It is either the original object expression node (when the
     * extractor did not transform anything) or the identifier of the newly
     * created host variable declaration.
     */
    nodeToReplace: ESTree.Node;

    /**
     * Statement that hosts the object expression after the extractor run.
     * It is either the original host statement or the newly created host
     * variable declaration statement, and it is passed to the next extractor.
     */
    objectExpressionHostStatement: ESTree.Statement;

    /**
     * Object expression node the next extractor in the pipeline has to process.
     */
    objectExpressionNode: ESTree.ObjectExpression;
}
