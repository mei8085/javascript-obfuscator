import { inject, injectable } from 'inversify';
import { ServiceIdentifiers } from '../../../container/ServiceIdentifiers';

import * as ESTree from 'estree';

import { TNodeWithStatements } from '../../../types/node/TNodeWithStatements';
import { TObjectExpressionKeysTransformerCustomNodeFactory } from '../../../types/container/custom-nodes/TObjectExpressionKeysTransformerCustomNodeFactory';
import { IObjectExpressionExtractorResult } from '../../../interfaces/node-transformers/converting-transformers/object-expression-extractors/IObjectExpressionExtractorResult';
import { IObjectExpressionHostDeclaration } from '../../../interfaces/node-transformers/converting-transformers/object-expression-extractors/IObjectExpressionHostDeclaration';
import { TStatement } from '../../../types/node/TStatement';

import { ICustomNode } from '../../../interfaces/custom-nodes/ICustomNode';
import { TInitialData } from '../../../types/TInitialData';
import { IObjectExpressionExtractor } from '../../../interfaces/node-transformers/converting-transformers/object-expression-extractors/IObjectExpressionExtractor';

import { ObjectExpressionKeysTransformerCustomNode } from '../../../enums/custom-nodes/ObjectExpressionKeysTransformerCustomNode';

import { ObjectExpressionVariableDeclarationHostNode } from '../../../custom-nodes/object-expression-keys-transformer-nodes/ObjectExpressionVariableDeclarationHostNode';
import { NodeAppender } from '../../../node/NodeAppender';
import { NodeGuards } from '../../../node/NodeGuards';
import { NodeStatementUtils } from '../../../node/NodeStatementUtils';
import { NodeUtils } from '../../../node/NodeUtils';
import { TNodeWithLexicalScope } from '../../../types/node/TNodeWithLexicalScope';
import { NodeLexicalScopeUtils } from '../../../node/NodeLexicalScopeUtils';

@injectable()
export class ObjectExpressionToVariableDeclarationExtractor implements IObjectExpressionExtractor {
    /**
     * @type {TObjectExpressionKeysTransformerCustomNodeFactory}
     */
    private readonly objectExpressionKeysTransformerCustomNodeFactory: TObjectExpressionKeysTransformerCustomNodeFactory;

    /**
     * @param {TObjectExpressionKeysTransformerCustomNodeFactory} objectExpressionKeysTransformerCustomNodeFactory
     */
    public constructor(
        @inject(ServiceIdentifiers.Factory__IObjectExpressionKeysTransformerCustomNode)
        objectExpressionKeysTransformerCustomNodeFactory: TObjectExpressionKeysTransformerCustomNodeFactory
    ) {
        this.objectExpressionKeysTransformerCustomNodeFactory = objectExpressionKeysTransformerCustomNodeFactory;
    }

    /**
     * extracts object expression:
     *     var object = {
     *          foo: 1,
     *          bar: 2
     *     };
     *
     * to:
     *     var _0xabc123 = {
     *          foo: 1,
     *          bar: 2
     *     };
     *     var object = _0xabc123;
     *
     * @param {ObjectExpression} objectExpressionNode
     * @param {Statement} hostStatement
     * @returns {IObjectExpressionExtractorResult}
     */
    public extract(
        objectExpressionNode: ESTree.ObjectExpression,
        hostStatement: ESTree.Statement
    ): IObjectExpressionExtractorResult {
        // Stage 1: construct the detached host variable declaration without mutating the AST
        const hostDeclaration: IObjectExpressionHostDeclaration = this.constructHostDeclaration(objectExpressionNode);

        // Stage 2: insert the host declaration before the original host statement
        this.insertHostDeclaration(hostDeclaration, hostStatement);

        return {
            nodeToReplace: hostDeclaration.hostIdentifierNode,
            objectExpressionHostStatement: hostDeclaration.hostStatement,
            objectExpressionNode: hostDeclaration.objectExpressionNode
        };
    }

    /**
     * Construction stage.
     *
     * Builds a new variable declaration hosting the same properties as the
     * original object expression and extracts the identifier and object
     * expression nodes the next pipeline stage works with.
     *
     * The returned structure contains detached nodes only: nothing is inserted
     * into the AST and no `parentNode` is updated at this point.
     *
     * @param {ObjectExpression} objectExpressionNode
     * @returns {IObjectExpressionHostDeclaration}
     */
    private constructHostDeclaration(
        objectExpressionNode: ESTree.ObjectExpression
    ): IObjectExpressionHostDeclaration {
        const hostStatement: ESTree.Statement = NodeStatementUtils.getRootStatementOfNode(objectExpressionNode);
        const hostNodeWithStatements: TNodeWithStatements = NodeStatementUtils.getScopeOfNode(hostStatement);
        const lexicalScopeNode: TNodeWithLexicalScope | null = NodeGuards.isNodeWithLexicalScope(hostNodeWithStatements)
            ? hostNodeWithStatements
            : (NodeLexicalScopeUtils.getLexicalScope(hostNodeWithStatements) ?? null);

        if (!lexicalScopeNode) {
            throw new Error('Cannot find lexical scope node for the host statement node');
        }

        const hostVariableDeclaration: ESTree.VariableDeclaration = this.createHostVariableDeclaration(
            lexicalScopeNode,
            objectExpressionNode.properties
        );

        return {
            hostStatement: hostVariableDeclaration,
            hostIdentifierNode: this.getObjectExpressionIdentifierNode(hostVariableDeclaration),
            objectExpressionNode: this.getObjectExpressionNode(hostVariableDeclaration)
        };
    }

    /**
     * Insertion stage.
     *
     * Places the constructed host variable declaration before the original host
     * statement and parentizes the inserted nodes.
     *
     * @param {IObjectExpressionHostDeclaration} hostDeclaration
     * @param {Statement} hostStatement
     */
    private insertHostDeclaration(
        hostDeclaration: IObjectExpressionHostDeclaration,
        hostStatement: ESTree.Statement
    ): void {
        const hostNodeWithStatements: TNodeWithStatements = NodeStatementUtils.getScopeOfNode(hostStatement);
        const statementsToInsert: TStatement[] = [hostDeclaration.hostStatement];

        NodeAppender.insertBefore(hostNodeWithStatements, statementsToInsert, hostStatement);
        NodeUtils.parentizeAst(hostDeclaration.hostStatement);
        NodeUtils.parentizeNode(hostDeclaration.hostStatement, hostNodeWithStatements);
    }

    /**
     * @param {TNodeWithLexicalScope} lexicalScopeNode
     * @param {(Property | SpreadElement)[]} properties
     * @returns {VariableDeclaration}
     */
    private createHostVariableDeclaration(
        lexicalScopeNode: TNodeWithLexicalScope,
        properties: (ESTree.Property | ESTree.SpreadElement)[]
    ): ESTree.VariableDeclaration {
        const variableDeclarationHostNodeCustomNode: ICustomNode<
            TInitialData<ObjectExpressionVariableDeclarationHostNode>
        > = this.objectExpressionKeysTransformerCustomNodeFactory(
            ObjectExpressionKeysTransformerCustomNode.ObjectExpressionVariableDeclarationHostNode
        );

        variableDeclarationHostNodeCustomNode.initialize(lexicalScopeNode, properties);

        const statementNode: TStatement = variableDeclarationHostNodeCustomNode.getNode()[0];

        if (!statementNode || !NodeGuards.isVariableDeclarationNode(statementNode)) {
            throw new Error(
                '`objectExpressionHostCustomNode.getNode()[0]` should returns array with `VariableDeclaration` node'
            );
        }

        return statementNode;
    }

    /**
     * @param {VariableDeclaration} objectExpressionHostNode
     * @returns {Identifier}
     */
    private getObjectExpressionIdentifierNode(objectExpressionHostNode: ESTree.VariableDeclaration): ESTree.Identifier {
        const newObjectExpressionIdentifierNode: ESTree.Pattern = objectExpressionHostNode.declarations[0].id;

        if (!NodeGuards.isIdentifierNode(newObjectExpressionIdentifierNode)) {
            throw new Error(
                '`objectExpressionHostNode` should contain `VariableDeclarator` node with `Identifier` id property'
            );
        }

        return newObjectExpressionIdentifierNode;
    }

    /**
     * @param {VariableDeclaration} objectExpressionHostNode
     * @returns {Identifier}
     */
    private getObjectExpressionNode(objectExpressionHostNode: ESTree.VariableDeclaration): ESTree.ObjectExpression {
        const newObjectExpressionNode: ESTree.Expression | null = objectExpressionHostNode.declarations[0].init ?? null;

        if (!newObjectExpressionNode || !NodeGuards.isObjectExpressionNode(newObjectExpressionNode)) {
            throw new Error(
                '`objectExpressionHostNode` should contain `VariableDeclarator` node with `ObjectExpression` init property'
            );
        }

        return newObjectExpressionNode;
    }
}
