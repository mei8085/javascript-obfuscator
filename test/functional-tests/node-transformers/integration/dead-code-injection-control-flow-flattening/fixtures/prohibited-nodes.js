(function () {
    class Base {
        constructor(seed) {
            this.baseSeed = seed;
        }

        describe() {
            return 'base-' + this.baseSeed;
        }
    }

    class Derived extends Base {
        #secret;

        constructor(seed) {
            super(seed);
            this.#secret = seed * 0x2;
        }

        async resolveAsync(value) {
            var step1 = value;
            var step2 = step1 + 0x1;
            var step3 = step2 + 0x1;
            var step4 = step3 + 0x1;
            var step5 = step4 + 0x1;
            var awaited = await Promise.resolve(step5);

            return awaited + this.#secret;
        }

        *generate(limit) {
            var step1 = limit;
            var step2 = step1 + 0x1;
            var step3 = step2 + 0x1;
            var step4 = step3 + 0x1;
            var step5 = step4 + 0x1;

            yield step1;
            yield step5;
        }

        async iterate(values) {
            var seen = [];
            var counter = 0x0;
            var marker = 'seen';
            var total = 0x0;
            var done = 'ok';

            for await (const value of values) {
                seen.push(marker + value);
                counter++;
                total += value;
            }

            return {
                seen: seen,
                counter: counter,
                total: total,
                done: done,
                parent: super.describe()
            };
        }

        secretValue() {
            return this.#secret;
        }
    }

    function eligibleHelperOne() {
        var a = 0x1;
        var b = 0x2;
        var c = 0x3;
        var d = 0x4;
        var e = 0x5;

        return a + b + c + d + e;
    }

    function eligibleHelperTwo() {
        var a = 0x6;
        var b = 0x7;
        var c = 0x8;
        var d = 0x9;
        var e = 0xa;

        return a + b + c + d + e;
    }

    function eligibleHelperThree() {
        var a = 0xb;
        var b = 0xc;
        var c = 0xd;
        var d = 0xe;
        var e = 0xf;

        return a + b + c + d + e;
    }

    function eligibleHelperFour() {
        var a = 0x10;
        var b = 0x11;
        var c = 0x12;
        var d = 0x13;
        var e = 0x14;

        return a + b + c + d + e;
    }

    function eligibleHelperFive() {
        var a = 0x15;
        var b = 0x16;
        var c = 0x17;
        var d = 0x18;
        var e = 0x19;

        return a + b + c + d + e;
    }

    var instance = new Derived(0x7);

    globalThis.__dcicffProhibitedNodes = {
        secret: instance.secretValue(),
        generated: [...instance.generate(0x3)],
        helpers:
            eligibleHelperOne() +
            eligibleHelperTwo() +
            eligibleHelperThree() +
            eligibleHelperFour() +
            eligibleHelperFive(),
        asyncPromise: instance.resolveAsync(0xa),
        iteratePromise: instance.iterate([Promise.resolve(0x1), Promise.resolve(0x2), Promise.resolve(0x3)])
    };
})();
