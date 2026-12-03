import 'reflect-metadata';

import { assert } from 'chai';

import { ServiceIdentifiers } from '../../../../src/container/ServiceIdentifiers';

import { IControlFlowStorageIdsRegistry } from '../../../../src/interfaces/storages/control-flow-transformers/IControlFlowStorageIdsRegistry';
import { IInversifyContainerFacade } from '../../../../src/interfaces/container/IInversifyContainerFacade';

import { InversifyContainerFacade } from '../../../../src/container/InversifyContainerFacade';

const getRegistryInstance = (): IControlFlowStorageIdsRegistry => {
    const inversifyContainerFacade: IInversifyContainerFacade = new InversifyContainerFacade();

    inversifyContainerFacade.load('', '', {});

    return inversifyContainerFacade.get<IControlFlowStorageIdsRegistry>(
        ServiceIdentifiers.IControlFlowStorageIdsRegistry
    );
};

describe('ControlFlowStorageIdsRegistry', () => {
    describe('generateUniqueIdentifier', () => {
        describe('Variant #1: generates identifiers from the given factory', () => {
            let identifier: string;

            before(() => {
                const registry: IControlFlowStorageIdsRegistry = getRegistryInstance();

                identifier = registry.generateUniqueIdentifier(() => 'abcdef');
            });

            it('should return the generated identifier', () => {
                assert.equal(identifier, 'abcdef');
            });
        });

        describe('Variant #2: keeps retrying until an unused identifier is generated', () => {
            let identifier: string;
            let attempts: number;

            before(() => {
                const registry: IControlFlowStorageIdsRegistry = getRegistryInstance();

                // Pre-register `first` so it collides on the next generation
                registry.generateUniqueIdentifier(() => 'first');
                attempts = 0;

                identifier = registry.generateUniqueIdentifier(() => {
                    attempts += 1;

                    // The first two values collide with already registered identifiers
                    if (attempts <= 2) {
                        return 'first';
                    }

                    if (attempts === 3) {
                        return 'second';
                    }

                    return 'third';
                });
            });

            it('should skip the already used identifier and return a unique one', () => {
                assert.equal(identifier, 'second');
            });

            it('should retry the identifier factory until a free identifier is produced', () => {
                assert.equal(attempts, 3);
            });
        });

        describe('Variant #3: never returns the same identifier twice', () => {
            const samplesCount: number = 1000;

            let identifiers: string[];

            before(() => {
                const registry: IControlFlowStorageIdsRegistry = getRegistryInstance();
                let counter: number = 0;

                identifiers = Array.from({ length: samplesCount }, () =>
                    registry.generateUniqueIdentifier(() => `identifier-${counter++}`)
                );
            });

            it('should return a unique identifier on every call', () => {
                assert.equal(new Set(identifiers).size, samplesCount);
            });
        });
    });

    describe('has', () => {
        describe('Variant #1: tracks generated identifiers', () => {
            let registry: IControlFlowStorageIdsRegistry;

            before(() => {
                registry = getRegistryInstance();
                registry.generateUniqueIdentifier(() => 'tracked');
            });

            it('should return `true` for a generated identifier', () => {
                assert.isTrue(registry.has('tracked'));
            });

            it('should return `false` for an identifier that was never generated', () => {
                assert.isFalse(registry.has('not-generated'));
            });
        });
    });

    describe('per-obfuscation isolation', () => {
        it('should not share identifiers between two container instances', () => {
            const firstFacade: IInversifyContainerFacade = new InversifyContainerFacade();

            firstFacade.load('', '', {});

            const firstRegistry: IControlFlowStorageIdsRegistry = firstFacade.get<IControlFlowStorageIdsRegistry>(
                ServiceIdentifiers.IControlFlowStorageIdsRegistry
            );

            firstRegistry.generateUniqueIdentifier(() => 'shared-name');

            const secondFacade: IInversifyContainerFacade = new InversifyContainerFacade();

            secondFacade.load('', '', {});

            const secondRegistry: IControlFlowStorageIdsRegistry = secondFacade.get<IControlFlowStorageIdsRegistry>(
                ServiceIdentifiers.IControlFlowStorageIdsRegistry
            );

            assert.isFalse(secondRegistry.has('shared-name'));

            firstFacade.unload();
            secondFacade.unload();
        });
    });
});
