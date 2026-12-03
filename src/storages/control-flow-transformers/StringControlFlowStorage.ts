import { inject, injectable, injectFromBase } from 'inversify';
import { ServiceIdentifiers } from '../../container/ServiceIdentifiers';

import { TIdentifierNamesGeneratorFactory } from '../../types/container/generators/TIdentifierNamesGeneratorFactory';

import { IControlFlowStorageIdsRegistry } from '../../interfaces/storages/control-flow-transformers/IControlFlowStorageIdsRegistry';
import { IOptions } from '../../interfaces/options/IOptions';
import { IRandomGenerator } from '../../interfaces/utils/IRandomGenerator';

import { FunctionControlFlowStorage } from './FunctionControlFlowStorage';

@injectFromBase()
@injectable()
export class StringControlFlowStorage extends FunctionControlFlowStorage {
    /**
     * @type {IControlFlowStorageIdsRegistry}
     */
    private readonly stringControlFlowStorageIdsRegistry: IControlFlowStorageIdsRegistry;

    /**
     * @param {IRandomGenerator} randomGenerator
     * @param {IOptions} options
     * @param {TIdentifierNamesGeneratorFactory} identifierNamesGeneratorFactory
     * @param {IControlFlowStorageIdsRegistry} controlFlowStorageIdsRegistry
     */
    public constructor(
        @inject(ServiceIdentifiers.IRandomGenerator) randomGenerator: IRandomGenerator,
        @inject(ServiceIdentifiers.IOptions) options: IOptions,
        @inject(ServiceIdentifiers.Factory__IIdentifierNamesGenerator)
        identifierNamesGeneratorFactory: TIdentifierNamesGeneratorFactory,
        @inject(ServiceIdentifiers.IControlFlowStorageIdsRegistry)
        controlFlowStorageIdsRegistry: IControlFlowStorageIdsRegistry
    ) {
        super(randomGenerator, options, identifierNamesGeneratorFactory, controlFlowStorageIdsRegistry);

        this.stringControlFlowStorageIdsRegistry = controlFlowStorageIdsRegistry;
    }

    public override initialize(): void {
        super.initialize();

        this.storageId = this.stringControlFlowStorageIdsRegistry.generateUniqueIdentifier(() =>
            this.identifierNamesGenerator.generateForGlobalScope()
        );
    }
}
