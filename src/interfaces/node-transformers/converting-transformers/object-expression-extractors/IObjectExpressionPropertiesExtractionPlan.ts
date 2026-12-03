import * as ESTree from 'estree';

/**
 * Extraction plan of a single nested object expression property.
 *
 * Keeps the relation between the nested `ObjectExpression` node and the
 * extraction plan collected from its properties so the application stage can
 * process the nested object without re-reading the property nodes.
 */
export interface IObjectExpressionNestedExtractionPlan {
    /**
     * The nested object expression node used as the value of the parent property
     */
    objectExpressionNode: ESTree.ObjectExpression;

    /**
     * Extraction plan collected from the nested object expression properties
     */
    extractionPlan: IObjectExpressionPropertiesExtractionPlan;
}

/**
 * Single entry of the object expression properties extraction plan.
 *
 * The entry is produced by the collection stage from an original property node
 * and consumed by the application stage to build an assignment statement of the form:
 *
 *     `memberExpressionHostNode[memberPropertyNode] = propertyValueNode`
 */
export interface IObjectExpressionPropertyExtract {
    /**
     * Index of the original property inside the object expression `properties` array.
     * Used by the application stage to remove the property from the object expression.
     */
    propertyIndex: number;

    /**
     * Original property node this entry was collected from.
     */
    propertyNode: ESTree.Property;

    /**
     * Expression used as the property part of the computed member expression.
     *
     * It is a `Literal` node for non-computed keys and computed literal keys,
     * and an `Identifier` node for computed identifier keys. The decision about
     * the expression form is made during the collection stage and is part of
     * the data contract consumed by the application stage.
     */
    memberPropertyNode: ESTree.Expression;

    /**
     * Property value expression moved to the right side of the assignment statement.
     */
    propertyValueNode: ESTree.Expression;

    /**
     * Extraction plan of a nested object expression used as the property value,
     * or `null` when the property value is not an object expression.
     */
    nestedExtractionPlan: IObjectExpressionNestedExtractionPlan | null;
}

/**
 * Data contract between the collection stage and the application stage of
 * the `BasePropertiesExtractor`.
 *
 * The collection stage only reads object expression properties and builds
 * detached AST nodes, it never mutates the source AST or inserts statements.
 * The application stage owns all AST mutations and consumes exactly this plan.
 */
export interface IObjectExpressionPropertiesExtractionPlan {
    /**
     * Property extraction entries ordered by the original property position
     * inside the object expression, so the generated assignment statements
     * preserve the original key order.
     */
    extracts: IObjectExpressionPropertyExtract[];
}
