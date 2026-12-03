import { inject, injectable, injectFromBase, postConstruct } from 'inversify';
import { ServiceIdentifiers } from '../../container/ServiceIdentifiers';

import { TIdentifierNamesGeneratorFactory } from '../../types/container/generators/TIdentifierNamesGeneratorFactory';

import { IControlFlowStorage } from '../../interfaces/storages/control-flow-transformers/IControlFlowStorage';
import { IControlFlowStorageIdsRegistry } from '../../interfaces/storages/control-flow-transformers/IControlFlowStorageIdsRegistry';
import { ICustomNode } from '../../interfaces/custom-nodes/ICustomNode';
import { IIdentifierNamesGenerator } from '../../interfaces/generators/identifier-names-generators/IIdentifierNamesGenerator';
import { IOptions } from '../../interfaces/options/IOptions';
import { IRandomGenerator } from '../../interfaces/utils/IRandomGenerator';

import { MapStorage } from '../MapStorage';

@injectFromBase()
@injectable()
export class FunctionControlFlowStorage extends MapStorage<string, ICustomNode> implements IControlFlowStorage {
    /**
     * Length of the generated storage identifier.
     *
     * @type {number}
     */
    private static readonly storageIdLength: number = 6;

    /**
     * @type {IIdentifierNamesGenerator}
     */
    protected readonly identifierNamesGenerator: IIdentifierNamesGenerator;

    /**
     * @type {IControlFlowStorageIdsRegistry}
     */
    private readonly controlFlowStorageIdsRegistry: IControlFlowStorageIdsRegistry;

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
        super(randomGenerator, options);

        this.identifierNamesGenerator = identifierNamesGeneratorFactory(options);
        this.controlFlowStorageIdsRegistry = controlFlowStorageIdsRegistry;
    }

    @postConstruct()
    public override initialize(): void {
        super.initialize();

        this.storageId = this.generateStorageId();
    }

    /**
     * Generates a storage identifier that is unique within the current obfuscation run.
     *
     * The historical randomized alphabetic identifier format is kept unchanged, but the
     * per-obfuscation registry guarantees that distinct control flow storage objects never
     * share an identifier. This matters when several storage objects end up declared in the
     * same host scope: duplicate `const` declarations would otherwise make the output
     * unparseable.
     *
     * @returns {string}
     */
    protected generateStorageId(): string {
        return this.controlFlowStorageIdsRegistry.generateUniqueIdentifier(() =>
            this.randomGenerator.getRandomString(FunctionControlFlowStorage.storageIdLength)
        );
    }
}
