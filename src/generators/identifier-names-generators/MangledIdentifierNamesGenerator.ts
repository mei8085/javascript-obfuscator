import { inject, injectable, injectFromBase } from 'inversify';
import { ServiceIdentifiers } from '../../container/ServiceIdentifiers';

import { TNodeWithLexicalScope } from '../../types/node/TNodeWithLexicalScope';

import { IOptions } from '../../interfaces/options/IOptions';
import { IRandomGenerator } from '../../interfaces/utils/IRandomGenerator';

import { alphabetString } from '../../constants/AlphabetString';
import { alphabetStringUppercase } from '../../constants/AlphabetStringUppercase';
import { numbersString } from '../../constants/NumbersString';
import { reservedIdentifierNames } from '../../constants/ReservedIdentifierNames';
import { reservedJavaScriptIdentifierNames } from '../../constants/ReservedJavaScriptIdentifierNames';

import { AbstractIdentifierNamesGenerator } from './AbstractIdentifierNamesGenerator';
import { NodeLexicalScopeUtils } from '../../node/NodeLexicalScopeUtils';

@injectFromBase()
@injectable()
export class MangledIdentifierNamesGenerator extends AbstractIdentifierNamesGenerator {
    /**
     * @type {number}
     */
    private static readonly initMangledNameCharacter: string = '9';

    /**
     * @type {string[]}
     */
    private static readonly nameSequence: string[] = [...`${numbersString}${alphabetString}${alphabetStringUppercase}`];

    /**
     * Names that a mangled candidate must never equal:
     *  - the complete set of ECMAScript reserved words / reserved literals, so generated
     *    binding names are always legal and cannot change language semantics;
     *  - the historical short reserved words and reserved global object identifiers
     *    (`Set`, `Map`, `Date`, etc.) that the sequential generator can reach early and
     *    that should not shadow well-known globals.
     *
     * The check is an exact match against the emitted name (including any
     * `identifiersPrefix`), while user `reservedNames` patterns are checked as
     * unanchored regular expressions by the base validator.
     *
     * @type {Set<string>}
     */
    private static readonly reservedNamesSet: Set<string> = new Set([
        ...reservedIdentifierNames,
        ...reservedJavaScriptIdentifierNames
    ]);

    /**
     * @type {string}
     */
    private lastMangledName: string = MangledIdentifierNamesGenerator.initMangledNameCharacter;

    /**
     * @type {WeakMap<TNodeWithLexicalScope, string>}
     */
    private readonly lastMangledNameForScopeMap: WeakMap<TNodeWithLexicalScope, string> = new WeakMap();

    /**
     * @type {WeakMap<string, string>}
     */
    private readonly lastMangledNameForLabelMap: Map<string, string> = new Map();

    /**
     * @param {IRandomGenerator} randomGenerator
     * @param {IOptions} options
     */
    public constructor(
        @inject(ServiceIdentifiers.IRandomGenerator) randomGenerator: IRandomGenerator,
        @inject(ServiceIdentifiers.IOptions) options: IOptions
    ) {
        super(randomGenerator, options);
    }

    /**
     * Generates next name based on a global previous mangled name
     * We can ignore nameLength parameter here, it hasn't sense with this generator
     *
     * @param {number} nameLength
     * @returns {string}
     */
    public generateNext(nameLength?: number): string {
        const identifierName: string = this.generateNewMangledName(this.lastMangledName);

        this.updatePreviousMangledName(identifierName);
        this.preserveName(identifierName);

        return identifierName;
    }

    /**
     * @param {number} nameLength
     * @returns {string}
     */
    public generateForGlobalScope(nameLength?: number): string {
        return this.generateForGlobalScopeInternal((name) => this.isValidIdentifierName(name));
    }

    /**
     * @param {number} nameLength
     * @returns {string}
     */
    public generateForGlobalScopeWithAllScopesValidation(nameLength?: number): string {
        return this.generateForGlobalScopeInternal((name) => this.isValidIdentifierNameInAllScopes(name));
    }

    /**
     * @param {TNodeWithLexicalScope} lexicalScopeNode
     * @param {number} nameLength
     * @returns {string}
     */
    public generateForLexicalScope(lexicalScopeNode: TNodeWithLexicalScope, nameLength?: number): string {
        const lexicalScopes: TNodeWithLexicalScope[] = [
            lexicalScopeNode,
            ...NodeLexicalScopeUtils.getLexicalScopes(lexicalScopeNode)
        ];

        const lastMangledNameForScope: string = this.getLastMangledNameForScopes(lexicalScopes);
        const identifierName: string = this.generateNewMangledName(
            lastMangledNameForScope,
            (newIdentifierName: string) => this.isValidIdentifierNameInLexicalScopes(newIdentifierName, lexicalScopes)
        );

        this.lastMangledNameForScopeMap.set(lexicalScopeNode, identifierName);

        this.updatePreviousMangledName(identifierName);
        this.preserveNameForLexicalScope(identifierName, lexicalScopeNode);

        return identifierName;
    }

    /**
     * @param {string} label
     * @param {number} nameLength
     * @returns {string}
     */
    public generateForLabel(label: string, nameLength?: number): string {
        const lastMangledNameForLabel: string = this.getLastMangledNameForLabel(label);

        const identifierName: string = this.generateNewMangledName(lastMangledNameForLabel);

        this.updatePreviousMangledNameForLabel(identifierName, label, lastMangledNameForLabel);

        return identifierName;
    }

    /**
     * @param {string} nextName
     * @param {string} prevName
     * @returns {boolean}
     */
    // eslint-disable-next-line complexity
    public isIncrementedMangledName(nextName: string, prevName: string): boolean {
        if (nextName === prevName) {
            return false;
        }

        const nextNameLength: number = nextName.length;
        const prevNameLength: number = prevName.length;

        if (nextNameLength !== prevNameLength) {
            return nextNameLength > prevNameLength;
        }

        const nameSequence: string[] = this.getNameSequence();

        for (let i: number = 0; i < nextNameLength; i++) {
            const nextNameCharacter: string = nextName[i];
            const prevNameCharacter: string = prevName[i];

            if (nextNameCharacter === prevNameCharacter) {
                continue;
            }

            const indexOfNextNameCharacter: number = nameSequence.indexOf(nextNameCharacter);
            const indexOfPrevNameCharacter: number = nameSequence.indexOf(prevNameCharacter);

            return indexOfNextNameCharacter > indexOfPrevNameCharacter;
        }

        throw new Error('Something goes wrong during comparison of mangled names');
    }

    /**
     * @param {string} mangledName
     * @returns {boolean}
     */
    public override isValidIdentifierName(mangledName: string): boolean {
        return (
            super.isValidIdentifierName(mangledName) &&
            !MangledIdentifierNamesGenerator.reservedNamesSet.has(mangledName)
        );
    }

    /**
     * @returns {string[]}
     */
    protected getNameSequence(): string[] {
        return MangledIdentifierNamesGenerator.nameSequence;
    }

    /**
     * @param {string} name
     */
    protected updatePreviousMangledName(name: string): void {
        if (!this.isIncrementedMangledName(name, this.lastMangledName)) {
            return;
        }

        this.lastMangledName = name;
    }

    /**
     * @param {string} name
     * @param {string} label
     * @param {string} lastMangledNameForLabel
     */
    protected updatePreviousMangledNameForLabel(name: string, label: string, lastMangledNameForLabel: string): void {
        if (!this.isIncrementedMangledName(name, lastMangledNameForLabel)) {
            return;
        }

        this.lastMangledNameForLabelMap.set(label, name);
    }

    /**
     * Advances `previousMangledName` to the next name in the mangled sequence and
     * returns the first candidate that passes every avoidance check.
     *
     * The sequence is a deterministic, monotonic enumeration over `nameSequence`
     * (digits first, then letters). Rejected candidates (user `reservedNames`
     * patterns, JavaScript keywords, the built-in reserved global set, names
     * already preserved in the global set or in the validated lexical scopes) are
     * skipped by moving to the immediate successor, so every call keeps a stable
     * forward cursor and can never return the same name twice for the same cursor.
     *
     * @param {string} previousMangledName
     * @param {(newIdentifierName: string) => boolean} validationFunction
     * @returns {string}
     */
    protected generateNewMangledName(
        previousMangledName: string,
        validationFunction?: (newIdentifierName: string) => boolean
    ): string {
        let identifierName: string = previousMangledName;
        let validationAttempts: number = 0;

        for (;;) {
            identifierName = this.getNextMangledName(identifierName);

            // Fast rejection for names already used globally or blocked by the
            // built-in keyword / reserved-global set. The scope- and prefix-aware
            // validation below remains the source of truth.
            if (
                this.preservedNamesSet.has(identifierName) ||
                MangledIdentifierNamesGenerator.reservedNamesSet.has(identifierName)
            ) {
                continue;
            }

            const isValidIdentifierName: boolean =
                validationFunction?.(identifierName) ?? this.isValidIdentifierName(identifierName);

            if (isValidIdentifierName) {
                return identifierName;
            }

            this.checkGenerationAttempts(validationAttempts);
            validationAttempts++;
        }
    }

    /**
     * Returns the immediate successor of `name` in the mangled name sequence.
     *
     * The rightmost sequence character that is not the last alphabet character is
     * incremented and every character to its right is reset to `'0'`. When every
     * character is already the last sequence character, the name grows by one
     * character and starts with the first letter of the sequence followed by
     * zeroes.
     *
     * @param {string} name
     * @returns {string}
     */
    protected getNextMangledName(name: string): string {
        const nameSequence: string[] = this.getNameSequence();
        const nameSequenceLength: number = nameSequence.length;
        const nameLength: number = name.length;

        const zeroSequence: (num: number) => string = (num: number): string => '0'.repeat(num);

        let index: number = nameLength - 1;

        do {
            const character: string = name[index];
            const indexInSequence: number = nameSequence.indexOf(character);
            const lastNameSequenceIndex: number = nameSequenceLength - 1;

            if (indexInSequence !== lastNameSequenceIndex) {
                const previousNamePart: string = name.slice(0, index);
                const nextCharacter: string = nameSequence[indexInSequence + 1];
                const zeroSequenceLength: number = nameLength - (index + 1);
                const zeroSequenceCharacters: string = zeroSequence(zeroSequenceLength);

                return previousNamePart + nextCharacter + zeroSequenceCharacters;
            }

            --index;
        } while (index >= 0);

        const firstLetterCharacter: string = nameSequence[numbersString.length];

        return `${firstLetterCharacter}${zeroSequence(nameLength)}`;
    }

    /**
     * @param {(name: string) => boolean} validationFn
     * @returns {string}
     */
    private generateForGlobalScopeInternal(validationFn: (name: string) => boolean): string {
        const prefix: string = this.options.identifiersPrefix ? `${this.options.identifiersPrefix}` : '';

        const identifierName: string = this.generateNewMangledName(
            this.lastMangledName,
            (newIdentifierName: string) => {
                const identifierNameWithPrefix: string = `${prefix}${newIdentifierName}`;

                return validationFn(identifierNameWithPrefix);
            }
        );
        const identifierNameWithPrefix: string = `${prefix}${identifierName}`;

        this.updatePreviousMangledName(identifierName);
        this.preserveName(identifierNameWithPrefix);

        return identifierNameWithPrefix;
    }

    /**
     * @param {TNodeWithLexicalScope[]} lexicalScopeNodes
     * @returns {string}
     */
    private getLastMangledNameForScopes(lexicalScopeNodes: TNodeWithLexicalScope[]): string {
        for (const lexicalScope of lexicalScopeNodes) {
            const lastMangledName: string | null = this.lastMangledNameForScopeMap.get(lexicalScope) ?? null;

            if (!lastMangledName) {
                continue;
            }

            return lastMangledName;
        }

        return MangledIdentifierNamesGenerator.initMangledNameCharacter;
    }

    /**
     * @param {string} label
     * @returns {string}
     */
    private getLastMangledNameForLabel(label: string): string {
        const lastMangledName: string | null = this.lastMangledNameForLabelMap.get(label) ?? null;

        return lastMangledName ?? MangledIdentifierNamesGenerator.initMangledNameCharacter;
    }
}
