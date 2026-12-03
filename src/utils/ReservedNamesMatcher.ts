/**
 * Compiles the user-provided `reservedNames` patterns once and tests identifier
 * names against them.
 *
 * The matching semantics are identical to the previous per-call
 * `new RegExp(reservedName, 'g').exec(name) !== null` check: every pattern is
 * treated as a substring (unanchored) regular expression. Compiling the patterns
 * a single time per obfuscation run keeps the name generation loop fast when a
 * large number of candidates are rejected.
 */
export class ReservedNamesMatcher {
    /**
     * @type {RegExp[]}
     */
    private readonly reservedNamesRegexps: RegExp[];

    /**
     * @param {string[]} reservedNames
     */
    public constructor(reservedNames: string[]) {
        this.reservedNamesRegexps = reservedNames.map((reservedName: string) => new RegExp(reservedName));
    }

    /**
     * Checks whether the given identifier name matches at least one reserved name
     * pattern.
     *
     * @param {string} name
     * @returns {boolean}
     */
    public matches(name: string): boolean {
        return this.reservedNamesRegexps.some((reservedNameRegexp: RegExp) => reservedNameRegexp.test(name));
    }
}

/**
 * One-shot reserved names check for call sites that do not keep a matcher
 * instance. Prefer {@link ReservedNamesMatcher} inside hot generation loops.
 *
 * @param {string} name
 * @param {string[]} reservedNames
 * @returns {boolean}
 */
export const matchesReservedNames = (name: string, reservedNames: string[]): boolean =>
    new ReservedNamesMatcher(reservedNames).matches(name);
