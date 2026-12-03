import 'reflect-metadata';
import { InversifyContainerFacade } from '../src/container/InversifyContainerFacade';
import { ServiceIdentifiers } from '../src/container/ServiceIdentifiers';
import { IdentifierNamesGenerator } from '../src/enums/generators/identifier-names-generators/IdentifierNamesGenerator';
import { IRandomGenerator } from '../src/interfaces/utils/IRandomGenerator';

function make() {
    const c = new InversifyContainerFacade();
    c.load('var x = 1;', '', { seed: 0, identifierNamesGenerator: IdentifierNamesGenerator.MangledShuffledIdentifierNamesGenerator } as any);
    const rg = c.get<IRandomGenerator>(ServiceIdentifiers.IRandomGenerator);
    const g: any = c.getNamed(ServiceIdentifiers.IIdentifierNamesGenerator, IdentifierNamesGenerator.MangledShuffledIdentifierNamesGenerator);
    return { c, rg, g };
}
const a = make(); const b = make();
console.log('rawSeed A:', (a.rg as any).getRawSeed());
console.log('rawSeed B:', (b.rg as any).getRawSeed());
console.log('rand A:', [0,1,2,3,4].map(() => a.rg.getRandomInteger(0, 99999)).join(','));
console.log('rand B:', [0,1,2,3,4].map(() => b.rg.getRandomInteger(0, 99999)).join(','));
console.log('seq A:', (a.g as any).nameSequence.join(''));
console.log('seq B:', (b.g as any).nameSequence.join(''));
