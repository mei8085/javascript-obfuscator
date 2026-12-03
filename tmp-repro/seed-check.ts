import 'reflect-metadata';
import { InversifyContainerFacade } from '../src/container/InversifyContainerFacade';
import { ServiceIdentifiers } from '../src/container/ServiceIdentifiers';
import { IdentifierNamesGenerator } from '../src/enums/generators/identifier-names-generators/IdentifierNamesGenerator';
import { IIdentifierNamesGenerator } from '../src/interfaces/generators/identifier-names-generators/IIdentifierNamesGenerator';

const seq = (seed: number) => {
    const c = new InversifyContainerFacade();
    c.load('var x = 1;', '', { identifierNamesGenerator: IdentifierNamesGenerator.MangledShuffledIdentifierNamesGenerator, seed } as any);
    const g = c.getNamed<IIdentifierNamesGenerator>(ServiceIdentifiers.IIdentifierNamesGenerator, IdentifierNamesGenerator.MangledShuffledIdentifierNamesGenerator);
    return Array.from({ length: 40 }, () => g.generateForGlobalScope());
};
const sA = seq(4242), sB = seq(4242), s1 = seq(1), s99 = seq(99);
console.log('seed4242 first 8 A:', sA.slice(0, 8).join(' '));
console.log('seed4242 first 8 B:', sB.slice(0, 8).join(' '));
console.log('same nonzero seed deterministic:', JSON.stringify(sA) === JSON.stringify(sB));
console.log('different seeds differ:', JSON.stringify(sA) !== JSON.stringify(s1), JSON.stringify(sA) !== JSON.stringify(s99));
// plain mangled is seed-independent and deterministic
const m = () => { const c = new InversifyContainerFacade(); c.load('var x = 1;', '', { identifierNamesGenerator: IdentifierNamesGenerator.MangledIdentifierNamesGenerator, seed: 7 } as any); return c.getNamed<IIdentifierNamesGenerator>(ServiceIdentifiers.IIdentifierNamesGenerator, IdentifierNamesGenerator.MangledIdentifierNamesGenerator); };
const mm1 = Array.from({length: 30}, () => m().generateForGlobalScope());
console.log('mangled first 10:', mm1.slice(0,10).join(' '));
