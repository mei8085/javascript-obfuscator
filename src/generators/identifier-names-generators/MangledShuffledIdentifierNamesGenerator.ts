import { inject, injectable, injectFromBase, postConstruct } from 'inversify';
import { ServiceIdentifiers } from '../../container/ServiceIdentifiers';

import { IArrayUtils } from '../../interfaces/utils/IArrayUtils';
import { IOptions } from '../../interfaces/options/IOptions';
import { IRandomGenerator } from '../../interfaces/utils/IRandomGenerator';

import { numbersString } from '../../constants/NumbersString';
import { alphabetString } from '../../constants/AlphabetString';
import { alphabetStringUppercase } from '../../constants/AlphabetStringUppercase';

import { MangledIdentifierNamesGenerator } from './MangledIdentifierNamesGenerator';

@injectFromBase()
@injectable()
export class MangledShuffledIdentifierNamesGenerator extends MangledIdentifierNamesGenerator {
    /**
     * Shuffled name sequence owned by this generator instance.
     *
     * It must not be a `static` field: every obfuscation run creates its own
     * container and generator, and the shuffle is derived from that run's seeded
     * random generator (seed + source code hash). A shared static sequence would
     * make later runs ignore their seed and leak the first run's permutation across
     * files / seeds inside one process.
     *
     * @type {string[]}
     */
    private nameSequence: string[] = [];

    /**
     * @type {IArrayUtils}
     */
    private readonly arrayUtils: IArrayUtils;

    /**
     * @param {IArrayUtils} arrayUtils
     * @param {IRandomGenerator} randomGenerator
     * @param {IOptions} options
     */
    public constructor(
        @inject(ServiceIdentifiers.IArrayUtils) arrayUtils: IArrayUtils,
        @inject(ServiceIdentifiers.IRandomGenerator) randomGenerator: IRandomGenerator,
        @inject(ServiceIdentifiers.IOptions) options: IOptions
    ) {
        super(randomGenerator, options);

        this.arrayUtils = arrayUtils;
    }

    /**
     * Builds the per-instance shuffled sequence. Digits keep their fixed order so
     * the sequence prefix and the length-growth rules stay compatible with the
     * base mangled generator; only the letter alphabet is shuffled with the
     * run-specific seeded random generator.
     */
    @postConstruct()
    public initialize(): void {
        this.nameSequence = [
            ...`${numbersString}`,
            ...this.arrayUtils.shuffle([...`${alphabetString}${alphabetStringUppercase}`])
        ];
    }

    /**
     * @returns {string[]}
     */
    protected override getNameSequence(): string[] {
        return this.nameSequence;
    }
}
