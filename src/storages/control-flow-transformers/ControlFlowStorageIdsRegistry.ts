import { injectable } from 'inversify';

import { IControlFlowStorageIdsRegistry } from '../../interfaces/storages/control-flow-transformers/IControlFlowStorageIdsRegistry';

@injectable()
export class ControlFlowStorageIdsRegistry implements IControlFlowStorageIdsRegistry {
    /**
     * @type {Set<string>}
     */
    private readonly identifiers: Set<string> = new Set();

    /**
     * @param {() => string} identifierGenerator
     * @returns {string}
     */
    public generateUniqueIdentifier(identifierGenerator: () => string): string {
        let identifier: string = identifierGenerator();

        while (this.identifiers.has(identifier)) {
            identifier = identifierGenerator();
        }

        this.identifiers.add(identifier);

        return identifier;
    }

    /**
     * @param {string} identifier
     * @returns {boolean}
     */
    public has(identifier: string): boolean {
        return this.identifiers.has(identifier);
    }
}
