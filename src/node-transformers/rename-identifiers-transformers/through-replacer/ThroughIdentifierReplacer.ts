import { inject, injectable } from 'inversify';
import { ServiceIdentifiers } from '../../../container/ServiceIdentifiers';

import * as ESTree from 'estree';

import { IGlobalIdentifierNamesCacheStorage } from '../../../interfaces/storages/identifier-names-cache/IGlobalIdentifierNamesCacheStorage';
import { IOptions } from '../../../interfaces/options/IOptions';
import { IThroughIdentifierReplacer } from '../../../interfaces/node-transformers/rename-identifiers-transformers/replacer/IThroughIdentifierReplacer';

import { reservedJavaScriptIdentifierNames } from '../../../constants/ReservedJavaScriptIdentifierNames';
import { NodeFactory } from '../../../node/NodeFactory';
import { ReservedNamesMatcher } from '../../../utils/ReservedNamesMatcher';

@injectable()
export class ThroughIdentifierReplacer implements IThroughIdentifierReplacer {
    /**
     * Complete set of JavaScript reserved words that a cached replacement must not equal.
     *
     * @type {Set<string>}
     */
    private static readonly reservedWordsSet: Set<string> = new Set(reservedJavaScriptIdentifierNames);

    /**
     * @type {IGlobalIdentifierNamesCacheStorage}
     */
    private readonly identifierNamesCacheStorage: IGlobalIdentifierNamesCacheStorage;

    /**
     * @type {IOptions}
     */
    private readonly options: IOptions;

    /**
     * Compiled `reservedNames` patterns used for both the original through
     * identifier and the cached replacement name.
     *
     * @type {ReservedNamesMatcher}
     */
    private readonly reservedNamesMatcher: ReservedNamesMatcher;

    /**
     * @param {IGlobalIdentifierNamesCacheStorage} identifierNamesCacheStorage
     * @param {IOptions} options
     */
    public constructor(
        @inject(ServiceIdentifiers.IGlobalIdentifierNamesCacheStorage)
        identifierNamesCacheStorage: IGlobalIdentifierNamesCacheStorage,
        @inject(ServiceIdentifiers.IOptions) options: IOptions
    ) {
        this.identifierNamesCacheStorage = identifierNamesCacheStorage;
        this.options = options;
        this.reservedNamesMatcher = new ReservedNamesMatcher(options.reservedNames);
    }

    /**
     * @param {Identifier} identifierNode
     * @returns {Identifier}
     */
    public replace(identifierNode: ESTree.Identifier): ESTree.Identifier {
        const identifierName: string = identifierNode.name;

        // Reserved original names must always stay untouched, even when a cache
        // mapping exists for them.
        if (!this.options.identifierNamesCache || this.reservedNamesMatcher.matches(identifierName)) {
            return NodeFactory.identifierNode(identifierName);
        }

        const cachedIdentifierName: string | undefined = this.identifierNamesCacheStorage.get(identifierName);

        // Reuse the cached cross-file name only when it is still legal under the
        // current reserved rules and is not a JavaScript reserved word. Otherwise
        // fall back to the original global reference, which keeps the code valid.
        if (
            !cachedIdentifierName ||
            this.reservedNamesMatcher.matches(cachedIdentifierName) ||
            ThroughIdentifierReplacer.reservedWordsSet.has(cachedIdentifierName)
        ) {
            return NodeFactory.identifierNode(identifierName);
        }

        return NodeFactory.identifierNode(cachedIdentifierName);
    }
}
