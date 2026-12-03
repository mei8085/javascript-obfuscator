import { injectable } from 'inversify';

import * as ESTree from 'estree';

import { TNodeWithStatements } from '../../../types/node/TNodeWithStatements';
import { IObjectExpressionExtractorResult } from '../../../interfaces/node-transformers/converting-transformers/object-expression-extractors/IObjectExpressionExtractorResult';
import {
    IObjectExpressionNestedExtractionPlan,
    IObjectExpressionPropertiesExtractionPlan,
    IObjectExpressionPropertyExtract
} from '../../../interfaces/node-transformers/converting-transformers/object-expression-extractors/IObjectExpressionPropertiesExtractionPlan';

import { IObjectExpressionExtractor } from '../../../interfaces/node-transformers/converting-transformers/object-expression-extractors/IObjectExpressionExtractor';

import { NodeAppender } from '../../../node/NodeAppender';
import { NodeFactory } from '../../../node/NodeFactory';
import { NodeGuards } from '../../../node/NodeGuards';
import { NodeStatementUtils } from '../../../node/NodeStatementUtils';
import { NodeUtils } from '../../../node/NodeUtils';

@injectable()
export class BasePropertiesExtractor implements IObjectExpressionExtractor {
    /**
     * @param {Property} propertyNode
     * @returns {string | null}
     */
    private static getPropertyNodeKeyName(propertyNode: ESTree.Property): string | null {
        const propertyKeyNode: ESTree.Expression | ESTree.PrivateIdentifier = propertyNode.key;

        if (
            NodeGuards.isLiteralNode(propertyKeyNode) &&
            (typeof propertyKeyNode.value === 'string' || typeof propertyKeyNode.value === 'number')
        ) {
            return propertyKeyNode.value.toString();
        }

        if (NodeGuards.isIdentifierNode(propertyKeyNode)) {
            return propertyKeyNode.name;
        }

        return null;
    }

    /**
     * @param {Property} node
     * @returns {boolean}
     */
    private static isProhibitedPropertyNode(node: ESTree.Property): boolean {
        return node.kind !== 'init';
    }

    /**
     * @param {Node} node
     * @returns {propertyValueNode is Pattern}
     */
    private static isProhibitedPattern(node: ESTree.Node): node is ESTree.Pattern {
        return (
            !node ||
            NodeGuards.isObjectPatternNode(node) ||
            NodeGuards.isArrayPatternNode(node) ||
            NodeGuards.isAssignmentPatternNode(node) ||
            NodeGuards.isRestElementNode(node)
        );
    }

    /**
     * Decides which expression form is used as the property part of the
     * computed member expression:
     *
     * - a `Literal` node for non-computed keys and computed literal keys
     *   (`foo: 1` and `['foo']: 1` both produce `object['foo'] = 1`)
     * - an `Identifier` node for computed identifier keys
     *   (`[foo]: 1` produces `object[foo] = 1`)
     *
     * @param {Property} property
     * @returns {boolean}
     */
    private static shouldCreateLiteralNode(property: ESTree.Property): boolean {
        return !property.computed || (property.computed && !!property.key && NodeGuards.isLiteralNode(property.key));
    }

    /**
     * extracts object expression properties:
     *     var _0xabc123 = {
     *          foo: 1,
     *          bar: 2
     *     };
     *
     * to:
     *     var _0xabc123 = {};
     *     _0xabc123['foo'] = 1;
     *     _0xabc123['bar'] = 2;
     *
     * @param {ObjectExpression} objectExpressionNode
     * @param {Statement} hostStatement
     * @returns {IObjectExpressionExtractorResult}
     */
    public extract(
        objectExpressionNode: ESTree.ObjectExpression,
        hostStatement: ESTree.Statement
    ): IObjectExpressionExtractorResult {
        const hostNode: ESTree.Node | undefined = objectExpressionNode.parentNode;

        if (hostNode && NodeGuards.isVariableDeclaratorNode(hostNode) && NodeGuards.isIdentifierNode(hostNode.id)) {
            this.transformObjectExpressionNode(objectExpressionNode, hostStatement, hostNode.id);
        }

        return {
            nodeToReplace: objectExpressionNode,
            objectExpressionHostStatement: hostStatement,
            objectExpressionNode: objectExpressionNode
        };
    }

    /**
     * @param {ObjectExpression} objectExpressionNode
     * @param {Statement} hostStatement
     * @param {Expression} memberExpressionHostNode
     */
    private transformObjectExpressionNode(
        objectExpressionNode: ESTree.ObjectExpression,
        hostStatement: ESTree.Statement,
        memberExpressionHostNode: ESTree.Expression
    ): void {
        // Stage 1: collect properties into an extraction plan without mutating the AST
        const extractionPlan: IObjectExpressionPropertiesExtractionPlan = this.collectPropertiesExtractionPlan(
            objectExpressionNode,
            hostStatement,
            memberExpressionHostNode
        );

        // Stage 2: apply the plan - mutate the AST, insert statements and parentize them
        this.applyPropertiesExtractionPlan(extractionPlan, objectExpressionNode, hostStatement, memberExpressionHostNode);
    }

    /**
     * Collection stage.
     *
     * Reads object expression properties and decides:
     * - which properties are eligible for extraction (and which stay in the object
     *   and keep working by their original runtime rules)
     * - what expression form each extracted member expression gets
     * - how nested object expressions are extracted
     *
     * The method only builds detached AST nodes. It does not modify the object
     * expression, does not insert statements and does not change any `parentNode`.
     *
     * @param {ObjectExpression} objectExpressionNode
     * @param {Statement} hostStatement
     * @param {Expression} memberExpressionHostNode
     * @returns {IObjectExpressionPropertiesExtractionPlan}
     */
    private collectPropertiesExtractionPlan(
        objectExpressionNode: ESTree.ObjectExpression,
        hostStatement: ESTree.Statement,
        memberExpressionHostNode: ESTree.Expression
    ): IObjectExpressionPropertiesExtractionPlan {
        const properties: (ESTree.Property | ESTree.SpreadElement)[] = objectExpressionNode.properties;
        const propertiesLength: number = properties.length;
        const extracts: IObjectExpressionPropertyExtract[] = [];

        // have to iterate in the reversed order to fast check spread elements and break iteration on them
        for (let i: number = propertiesLength - 1; i >= 0; i--) {
            const property: ESTree.Property | ESTree.SpreadElement = properties[i];

            // spread element: it and every property before it keep their original runtime rules
            if (NodeGuards.isSpreadElementNode(property)) {
                break;
            }

            if (BasePropertiesExtractor.isProhibitedPropertyNode(property)) {
                continue;
            }

            const propertyValue: ESTree.Expression | ESTree.Pattern = property.value;

            // invalid property node value
            if (BasePropertiesExtractor.isProhibitedPattern(propertyValue)) {
                continue;
            }

            const propertyKeyName: string | null = BasePropertiesExtractor.getPropertyNodeKeyName(property);

            // computed keys that are not literal/identifier (e.g. member expression) stay in the object
            if (!propertyKeyName) {
                continue;
            }

            const nestedExtractionPlan: IObjectExpressionNestedExtractionPlan | null =
                NodeGuards.isObjectExpressionNode(property.value)
                    ? {
                          objectExpressionNode: property.value,
                          extractionPlan: this.collectPropertiesExtractionPlan(
                              property.value,
                              hostStatement,
                              // replaced during the application stage with the actual member expression node
                              memberExpressionHostNode
                          )
                      }
                    : null;

            const shouldCreateLiteralNode: boolean = BasePropertiesExtractor.shouldCreateLiteralNode(property);
            const memberPropertyNode: ESTree.Expression = shouldCreateLiteralNode
                ? NodeFactory.literalNode(propertyKeyName)
                : NodeFactory.identifierNode(propertyKeyName);

            extracts.unshift({
                propertyIndex: i,
                propertyNode: property,
                memberPropertyNode,
                propertyValueNode: propertyValue,
                nestedExtractionPlan
            });
        }

        return { extracts };
    }

    /**
     * Application stage.
     *
     * Consumes the extraction plan produced by the collection stage and owns
     * all AST mutations:
     * - building and inserting assignment expression statements
     * - removing extracted properties from the object expression
     * - processing nested object expression extraction plans
     * - parentizing the inserted statements
     *
     * @param {IObjectExpressionPropertiesExtractionPlan} extractionPlan
     * @param {ObjectExpression} objectExpressionNode
     * @param {Statement} hostStatement
     * @param {Expression} memberExpressionHostNode
     */
    private applyPropertiesExtractionPlan(
        extractionPlan: IObjectExpressionPropertiesExtractionPlan,
        objectExpressionNode: ESTree.ObjectExpression,
        hostStatement: ESTree.Statement,
        memberExpressionHostNode: ESTree.Expression
    ): void {
        const expressionStatements: ESTree.ExpressionStatement[] = [];
        const removablePropertyIds: number[] = [];

        for (const extract of extractionPlan.extracts) {
            const memberExpressionNode: ESTree.MemberExpression = NodeFactory.memberExpressionNode(
                memberExpressionHostNode,
                extract.memberPropertyNode,
                true
            );
            const expressionStatementNode: ESTree.ExpressionStatement = NodeFactory.expressionStatementNode(
                NodeFactory.assignmentExpressionNode('=', memberExpressionNode, extract.propertyValueNode)
            );

            if (extract.nestedExtractionPlan) {
                this.applyPropertiesExtractionPlan(
                    extract.nestedExtractionPlan.extractionPlan,
                    extract.nestedExtractionPlan.objectExpressionNode,
                    hostStatement,
                    memberExpressionNode
                );
            }

            expressionStatements.push(expressionStatementNode);
            removablePropertyIds.push(extract.propertyIndex);
        }

        const hostNodeWithStatements: TNodeWithStatements = NodeStatementUtils.getScopeOfNode(hostStatement);

        this.filterExtractedObjectExpressionProperties(objectExpressionNode, removablePropertyIds);
        NodeAppender.insertAfter(hostNodeWithStatements, expressionStatements, hostStatement);
        // Only parentize the newly inserted statements, not the entire scope
        expressionStatements.forEach((statement) => {
            NodeUtils.parentizeAst(statement);
            NodeUtils.parentizeNode(statement, hostNodeWithStatements);
        });
    }

    /**
     * @param {ObjectExpression} objectExpressionNode
     * @param {number[]} removablePropertyIds
     */
    private filterExtractedObjectExpressionProperties(
        objectExpressionNode: ESTree.ObjectExpression,
        removablePropertyIds: number[]
    ): void {
        const removablePropertyIdsSet: Set<number> = new Set(removablePropertyIds);

        objectExpressionNode.properties = objectExpressionNode.properties.filter(
            (property: ESTree.Property | ESTree.SpreadElement, index: number) => !removablePropertyIdsSet.has(index)
        );
    }
}
