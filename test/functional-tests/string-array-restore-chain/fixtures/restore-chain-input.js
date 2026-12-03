module.exports = function restoreChainValues() {
    const escapes = "a\n\t\\'b\x41B\u{1F600}";
    const quotes = 'he said "it\'s" ok';
    const multibyte = '日本語テスト';
    const emoji = 'ab👋🏼cd';
    const regionalFlags = '🇺🇸🇯🇵';
    const zwj = '👨‍👩‍👧‍👦x';
    const combining = 'éx';
    const loneSurrogate = '\uD800z';
    const lineSeparators = 'a\u2028b\u2029c';
    const controlCharacters = 'q\u0000\u007f';
    const base64Lookalike = 'QUJDRA==';
    const rc4Lookalike = 'w74TGA==';
    const uriSequences = '%E2%9C%93%';
    const shortValue = 'ab';
    const chunkBoundaryValue = 'abcde';
    const longValue = 'abcdefghijklmnopqrstuvwxyz0123456789';

    function readNestedScope(prefix) {
        const shared = 'ab👋🏼cd';
        const nestedOnly = '日本語テスト';

        function readInnerScope() {
            const deepest = '👨‍👩‍👧‍👦x';

            return [shared, nestedOnly, deepest, prefix];
        }

        return readInnerScope();
    }

    const makeClosureReader = () => {
        const captured = "a\n\t\\'b\x41B\u{1F600}";

        return () => [captured, shortValue];
    };

    let caughtMessage;

    try {
        throw new Error('éx');
    } catch (error) {
        caughtMessage = error.message;
    }

    const repeatedValues = [emoji, escapes, multibyte];

    return {
        escapes,
        quotes,
        multibyte,
        emoji,
        regionalFlags,
        zwj,
        combining,
        loneSurrogate,
        lineSeparators,
        controlCharacters,
        base64Lookalike,
        rc4Lookalike,
        uriSequences,
        shortValue,
        chunkBoundaryValue,
        longValue,
        fromNestedScope: readNestedScope('prefix-' + multibyte),
        fromClosure: makeClosureReader()(),
        caughtMessage,
        repeatedValues
    };
};
