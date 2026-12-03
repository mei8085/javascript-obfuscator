import { assert } from 'chai';

import * as ESTree from 'estree';

import { ServiceIdentifiers } from '../../../src/container/ServiceIdentifiers';

import { TInputOptions } from '../../../src/types/options/TInputOptions';
import { TCustomCodeHelperFactory } from '../../../src/types/container/custom-code-helpers/TCustomCodeHelperFactory';
import { TStringArrayEncoding } from '../../../src/types/options/TStringArrayEncoding';

import { IInversifyContainerFacade } from '../../../src/interfaces/container/IInversifyContainerFacade';
import { INodeTransformer } from '../../../src/interfaces/node-transformers/INodeTransformer';
import { IStringArrayStorage } from '../../../src/interfaces/storages/string-array-transformers/IStringArrayStorage';
import { IStringArrayStorageAnalyzer } from '../../../src/interfaces/analyzers/string-array-storage-analyzer/IStringArrayStorageAnalyzer';
import { IStringArrayStorageItemData } from '../../../src/interfaces/storages/string-array-transformers/IStringArrayStorageItem';

import { CustomCodeHelper } from '../../../src/enums/custom-code-helpers/CustomCodeHelper';
import { NodeTransformer } from '../../../src/enums/node-transformers/NodeTransformer';
import { StringArrayEncoding } from '../../../src/enums/node-transformers/string-array-transformers/StringArrayEncoding';
import { StringArrayIndexesType } from '../../../src/enums/node-transformers/string-array-transformers/StringArrayIndexesType';
import { StringArrayWrappersType } from '../../../src/enums/node-transformers/string-array-transformers/StringArrayWrappersType';

import { NO_ADDITIONAL_NODES_PRESET } from '../../../src/options/presets/NoCustomNodes';

import { InversifyContainerFacade } from '../../../src/container/InversifyContainerFacade';
import { NodeFactory } from '../../../src/node/NodeFactory';
import { NodeUtils } from '../../../src/node/NodeUtils';

import { readFileAsString } from '../../helpers/readFileAsString';

import { JavaScriptObfuscator } from '../../../src/JavaScriptObfuscatorFacade';

/**
 * Restore chain contract
 *
 * The source protection of the obfuscated output is spread over three independent mechanisms:
 *
 * - `stringArrayEncoding` - values are stored encoded (`none`, `base64`, `rc4`);
 * - `stringArrayWrappersCount`/`stringArrayWrappersType`/`stringArrayWrappersChainedCalls` - values are
 *   returned through one or more wrapper layers, possibly through different lexical scopes;
 * - `splitStrings` - source literals are split into chunks at an arbitrary code-unit boundary.
 *
 * Each mechanism has a reverse step and the reverse steps must compose: whatever the wrapping order is,
 * the chain {string array function} -> {calls wrapper (per encoding)} -> {scope wrappers} -> `splitStrings`
 * concatenation must restore exactly the bytes (code units) of the original string, including escape
 * sequences, multi-byte characters (surrogate pairs, ZWJ sequences, regional indicators, combining marks)
 * and a lone surrogate. The tests below pin that contract by evaluating the obfuscated code and comparing
 * the runtime value with the value produced by the not obfuscated fixture.
 */
describe('String array restore chain contract', function () {
    this.timeout(100000);

    const restoreChainFixturePath: string = `${__dirname}/fixtures/restore-chain-input.js`;
    const sourceCode: string = readFileAsString(restoreChainFixturePath);
    const callsCount: number = 3;

    /**
     * Evaluates the code of the fixture and returns a stable JSON snapshot of the restored values.
     *
     * @param {string} code
     * @returns {string[]}
     */
    const evaluateRestoredValues = (code: string): string[] => {
        const moduleObject: { exports: () => object } = { exports: () => ({}) };

        new Function('module', code)(moduleObject);

        return Array.from({ length: callsCount }, (): string =>
            JSON.stringify(moduleObject.exports(), (key: string, value: unknown): unknown =>
                typeof value === 'string' ? `${value}|len=${value.length}` : value
            )
        );
    };

    const expectedRestoredValues: string[] = evaluateRestoredValues(sourceCode);

    const encodingVariants: { name: string; options: TInputOptions }[] = [
        {
            name: '`none` encoding',
            options: { stringArrayEncoding: [StringArrayEncoding.None] }
        },
        {
            name: '`base64` encoding',
            options: { stringArrayEncoding: [StringArrayEncoding.Base64] }
        },
        {
            name: '`rc4` encoding',
            options: { stringArrayEncoding: [StringArrayEncoding.Rc4] }
        },
        {
            name: 'mixed encodings',
            options: {
                stringArrayEncoding: [StringArrayEncoding.None, StringArrayEncoding.Base64, StringArrayEncoding.Rc4]
            }
        }
    ];

    const wrapperVariants: { name: string; options: TInputOptions }[] = [
        {
            name: 'wrappers are disabled',
            options: { stringArrayWrappersCount: 0 }
        },
        {
            name: 'single variable wrapper',
            options: {
                stringArrayWrappersCount: 1,
                stringArrayWrappersType: StringArrayWrappersType.Variable
            }
        },
        {
            name: 'chained variable wrappers',
            options: {
                stringArrayWrappersCount: 3,
                stringArrayWrappersChainedCalls: true,
                stringArrayWrappersType: StringArrayWrappersType.Variable
            }
        },
        {
            name: 'chained function wrappers',
            options: {
                stringArrayWrappersChainedCalls: true,
                stringArrayWrappersCount: 3,
                stringArrayWrappersParametersMaxCount: 5,
                stringArrayWrappersType: StringArrayWrappersType.Function
            }
        },
        {
            name: 'non-chained function wrappers',
            options: {
                stringArrayWrappersChainedCalls: false,
                stringArrayWrappersCount: 5,
                stringArrayWrappersParametersMaxCount: 5,
                stringArrayWrappersType: StringArrayWrappersType.Function
            }
        }
    ];

    const splitVariants: { name: string; options: TInputOptions }[] = [
        {
            name: 'strings are not split',
            options: { splitStrings: false, splitStringsChunkLength: 0 }
        },
        {
            name: 'chunk length is `1`',
            options: { splitStrings: true, splitStringsChunkLength: 1 }
        },
        {
            name: 'chunk length is `2`',
            options: { splitStrings: true, splitStringsChunkLength: 2 }
        },
        {
            name: 'chunk length is `3`',
            options: { splitStrings: true, splitStringsChunkLength: 3 }
        },
        {
            name: 'chunk length is `5`',
            options: { splitStrings: true, splitStringsChunkLength: 5 }
        }
    ];

    const runtimeFlavors: { name: string; options: TInputOptions }[] = [
        {
            name: 'default chain state',
            options: {}
        },
        {
            name: 'index shift, rotation, shuffle, calls transform and unicode escapes',
            options: {
                stringArrayCallsTransform: true,
                stringArrayCallsTransformThreshold: 1,
                stringArrayIndexesType: [
                    StringArrayIndexesType.HexadecimalNumber,
                    StringArrayIndexesType.HexadecimalNumericString
                ],
                stringArrayIndexShift: true,
                stringArrayRotate: true,
                stringArrayShuffle: true,
                unicodeEscapeSequence: true
            }
        }
    ];

    encodingVariants.forEach((encodingVariant): void => {
        wrapperVariants.forEach((wrapperVariant): void => {
            splitVariants.forEach((splitVariant): void => {
                runtimeFlavors.forEach((runtimeFlavor): void => {
                    describe(`${encodingVariant.name} / ${wrapperVariant.name} / ${splitVariant.name} / ${runtimeFlavor.name}`, () => {
                        let obfuscatedCode: string;
                        let restoredValues: string[];

                        before(() => {
                            obfuscatedCode = JavaScriptObfuscator.obfuscate(sourceCode, {
                                ...NO_ADDITIONAL_NODES_PRESET,
                                seed: 1,
                                stringArray: true,
                                stringArrayThreshold: 1,
                                ...encodingVariant.options,
                                ...wrapperVariant.options,
                                ...splitVariant.options,
                                ...runtimeFlavor.options
                            }).getObfuscatedCode();

                            restoredValues = evaluateRestoredValues(obfuscatedCode);
                        });

                        it('should restore the same value on every call of the restored function', () => {
                            assert.deepEqual(restoredValues, expectedRestoredValues);
                        });
                    });
                });
            });
        });
    });

    describe('Protection is not weakened by the chosen wrapper order', () => {
        const encodingSpecificLiterals: string[] = [
            '日本語テスト',
            '🇺🇸🇯🇵',
            '👨‍👩‍👧‍👦',
            'QUJDRA==',
            'w74TGA==',
            '%E2%9C%93%',
            'he said'
        ];

        [StringArrayEncoding.Base64, StringArrayEncoding.Rc4].forEach((stringArrayEncoding): void => {
            wrapperVariants.forEach((wrapperVariant): void => {
                splitVariants.forEach((splitVariant): void => {
                    it(`should keep encoded values out of the output: \`${stringArrayEncoding}\`, ${wrapperVariant.name}, ${splitVariant.name}`, () => {
                        const obfuscatedCode: string = JavaScriptObfuscator.obfuscate(sourceCode, {
                            ...NO_ADDITIONAL_NODES_PRESET,
                            seed: 1,
                            stringArray: true,
                            stringArrayEncoding: [stringArrayEncoding],
                            stringArrayThreshold: 1,
                            ...wrapperVariant.options,
                            ...splitVariant.options
                        }).getObfuscatedCode();

                        for (const literal of encodingSpecificLiterals) {
                            assert.notInclude(obfuscatedCode, literal);
                        }
                    });
                });
            });
        });

        it('should keep `base64` and `rc4` encoded values of a nesting scope hidden when split chunks are merged', () => {
            const obfuscatedCode: string = JavaScriptObfuscator.obfuscate(sourceCode, {
                ...NO_ADDITIONAL_NODES_PRESET,
                seed: 1,
                stringArray: true,
                stringArrayEncoding: [StringArrayEncoding.Base64, StringArrayEncoding.Rc4],
                stringArrayThreshold: 1,
                splitStrings: true,
                splitStringsChunkLength: 2,
                stringArrayWrappersCount: 5,
                stringArrayWrappersChainedCalls: true,
                stringArrayWrappersParametersMaxCount: 5,
                stringArrayWrappersType: StringArrayWrappersType.Function
            }).getObfuscatedCode();

            assert.notInclude(obfuscatedCode, '日本語テスト');
            assert.notInclude(obfuscatedCode, '👨‍👩‍👧‍👦');
            assert.notInclude(obfuscatedCode, '🇺🇸🇯🇵');
        });
    });

    describe('Restore chain primitives', () => {
        const restoreChainValues: string[] = [
            'plain value',
            "a\n\t\\'b\x41",
            '日本語テスト',
            'ab👋🏼cd',
            '🇺🇸🇯🇵',
            '👨‍👩‍👧‍👦x',
            'éx',
            '\uD800z',
            'a\u2028b\u2029c',
            'q\u0000\u007f',
            'abcdefghijklmnopqrstuvwxyz'
        ];

        describe('`splitStrings` chunks are restored to the original literal', () => {
            const chunkLengths: number[] = [1, 2, 3, 5, 10];

            const getSplitStringTransformer = (splitStringsChunkLength: number): INodeTransformer => {
                const inversifyContainerFacade: IInversifyContainerFacade = new InversifyContainerFacade();

                inversifyContainerFacade.load('', '', {
                    ...NO_ADDITIONAL_NODES_PRESET,
                    splitStrings: true,
                    splitStringsChunkLength
                });

                return inversifyContainerFacade.getNamed<INodeTransformer>(
                    ServiceIdentifiers.INodeTransformer,
                    NodeTransformer.SplitStringTransformer
                );
            };

            chunkLengths.forEach((splitStringsChunkLength: number): void => {
                it(`should concatenate chunks of length \`${splitStringsChunkLength}\` back to the original value`, () => {
                    const splitStringTransformer: INodeTransformer = getSplitStringTransformer(splitStringsChunkLength);

                    for (const value of restoreChainValues) {
                        const literalNode: ESTree.Literal = NodeFactory.literalNode(value);
                        const parentNode: ESTree.ExpressionStatement = NodeFactory.expressionStatementNode(literalNode);

                        NodeUtils.parentizeNode(literalNode, parentNode);

                        const transformedNode: ESTree.Node = <ESTree.Node>(
                            splitStringTransformer.transformNode(literalNode, parentNode)
                        );
                        const transformedCode: string = NodeUtils.convertStructureToCode([transformedNode]);
                        const restoredValue: string = new Function(`return ${transformedCode.replace(/;$/, '')};`)();

                        assert.equal(restoredValue, value, `value: ${JSON.stringify(value)}`);
                    }
                });
            });
        });

        describe('lone surrogate values stay out of the encoded string array', () => {
            const getStringArrayStorageAnalyzer = (encoding: TStringArrayEncoding): IStringArrayStorageAnalyzer => {
                const inversifyContainerFacade: IInversifyContainerFacade = new InversifyContainerFacade();

                inversifyContainerFacade.load('', '', {
                    ...NO_ADDITIONAL_NODES_PRESET,
                    stringArray: true,
                    stringArrayEncoding: [encoding],
                    stringArrayThreshold: 1
                });

                return inversifyContainerFacade.get<IStringArrayStorageAnalyzer>(
                    ServiceIdentifiers.IStringArrayStorageAnalyzer
                );
            };

            const analyzeLiteralValue = (
                stringArrayStorageAnalyzer: IStringArrayStorageAnalyzer,
                value: string
            ): ESTree.Literal => {
                const literalNode: ESTree.Literal = NodeFactory.literalNode(value);

                stringArrayStorageAnalyzer.analyzeLiteralNode(
                    literalNode,
                    NodeFactory.expressionStatementNode(literalNode)
                );

                return literalNode;
            };

            [StringArrayEncoding.Base64, StringArrayEncoding.Rc4].forEach((encoding): void => {
                it(`should not add a value with a lone surrogate to the string array with \`${encoding}\` encoding`, () => {
                    const stringArrayStorageAnalyzer: IStringArrayStorageAnalyzer =
                        getStringArrayStorageAnalyzer(encoding);
                    const literalNode: ESTree.Literal = analyzeLiteralValue(stringArrayStorageAnalyzer, '\uD800z');

                    assert.isUndefined(stringArrayStorageAnalyzer.getItemDataForLiteralNode(literalNode));
                });
            });

            it('should add a value with a valid surrogate pair to the string array with `base64` encoding', () => {
                const stringArrayStorageAnalyzer: IStringArrayStorageAnalyzer = getStringArrayStorageAnalyzer(
                    StringArrayEncoding.Base64
                );
                const literalNode: ESTree.Literal = analyzeLiteralValue(stringArrayStorageAnalyzer, 'ab👋🏼cd');

                assert.isOk(stringArrayStorageAnalyzer.getItemDataForLiteralNode(literalNode));
            });
        });

        describe('string array helpers compose into a single call chain', () => {
            /**
             * Values with a lone surrogate cannot be passed through `encodeURIComponent`, so they are
             * covered by the full obfuscation matrices only where the analyzer keeps them inline.
             */
            const loneSurrogateValue: string = '\uD800z';
            const helperCompositionValues: string[] = restoreChainValues.filter(
                (value: string): boolean => value !== loneSurrogateValue
            );

            const getHelperCompositionResult = (encoding: TStringArrayEncoding): string[] => {
                const inversifyContainerFacade: IInversifyContainerFacade = new InversifyContainerFacade();

                inversifyContainerFacade.load('', '', {
                    ...NO_ADDITIONAL_NODES_PRESET,
                    seed: 42,
                    stringArray: true,
                    stringArrayEncoding: [encoding],
                    stringArrayIndexShift: true,
                    stringArrayThreshold: 1
                });

                const customCodeHelperFactory = inversifyContainerFacade.get<TCustomCodeHelperFactory>(
                    ServiceIdentifiers.Factory__ICustomCodeHelper
                );
                const stringArrayStorage: IStringArrayStorage = inversifyContainerFacade.get<IStringArrayStorage>(
                    ServiceIdentifiers.IStringArrayStorage
                );

                stringArrayStorage.initialize();

                const stringArrayFunctionName: string = stringArrayStorage.getStorageName();
                const stringArrayCallsWrapperName: string = stringArrayStorage.getStorageCallsWrapperName(encoding);
                const indexShiftAmount: number = stringArrayStorage.getIndexShiftAmount();
                const stringArrayStorageItems: IStringArrayStorageItemData[] = helperCompositionValues.map(
                    (value: string): IStringArrayStorageItemData => stringArrayStorage.getOrThrow(value)
                );

                const stringArrayCodeHelper = customCodeHelperFactory(CustomCodeHelper.StringArray);
                stringArrayCodeHelper.initialize(stringArrayStorage, stringArrayFunctionName);

                const callsWrapperCodeHelperName: CustomCodeHelper = getCallsWrapperCodeHelperName(encoding);
                const callsWrapperCodeHelper = customCodeHelperFactory(callsWrapperCodeHelperName);
                callsWrapperCodeHelper.initialize(
                    stringArrayFunctionName,
                    stringArrayCallsWrapperName,
                    indexShiftAmount
                );

                const expressions: string[] = stringArrayStorageItems.map(
                    (stringArrayStorageItemData: IStringArrayStorageItemData): string => {
                        const argumentsList: string[] = [
                            String(indexShiftAmount + stringArrayStorageItemData.index),
                            ...(stringArrayStorageItemData.decodeKey
                                ? [JSON.stringify(stringArrayStorageItemData.decodeKey)]
                                : [])
                        ];

                        return `${stringArrayCallsWrapperName}(${argumentsList.join(', ')})`;
                    }
                );

                const code: string = [
                    NodeUtils.convertStructureToCode(stringArrayCodeHelper.getNode()),
                    NodeUtils.convertStructureToCode(callsWrapperCodeHelper.getNode()),
                    `return [${expressions.join(', ')}];`
                ].join('');

                return new Function(code)();
            };

            const getCallsWrapperCodeHelperName = (encoding: TStringArrayEncoding): CustomCodeHelper => {
                switch (encoding) {
                    case StringArrayEncoding.Base64:
                        return CustomCodeHelper.StringArrayCallsWrapperBase64;

                    case StringArrayEncoding.Rc4:
                        return CustomCodeHelper.StringArrayCallsWrapperRc4;

                    case StringArrayEncoding.None:
                    default:
                        return CustomCodeHelper.StringArrayCallsWrapper;
                }
            };

            [StringArrayEncoding.None, StringArrayEncoding.Base64, StringArrayEncoding.Rc4].forEach(
                (encoding: TStringArrayEncoding): void => {
                    it(`should restore values added to the storage with \`${encoding}\` encoding through the calls wrapper`, () => {
                        const restoredValues: string[] = getHelperCompositionResult(encoding);

                        assert.deepEqual(restoredValues, helperCompositionValues);
                    });
                }
            );
        });
    });
});
