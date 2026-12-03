/**
 * Registry of identifiers already used by control flow storage objects during one obfuscation
 * run.
 *
 * The registry is bound in the per-obfuscation dependency injection container, so it is shared
 * by every control flow storage of a single obfuscation and reset automatically for the next
 * one. It guarantees that two storage objects declared in the same host scope never receive
 * the same identifier, which would otherwise produce duplicate `const` declarations and an
 * unparseable output.
 */
export interface IControlFlowStorageIdsRegistry {
    /**
     * Generates and remembers an identifier that is unique within the current obfuscation run.
     *
     * @param {() => string} identifierGenerator
     * @returns {string}
     */
    generateUniqueIdentifier(identifierGenerator: () => string): string;

    /**
     * @param {string} identifier
     * @returns {boolean}
     */
    has(identifier: string): boolean;
}
