(function () {
    function eligibleBlock() {
        var a = 0x1;
        var b = 0x2;
        var c = 0x3;
        var d = 0x4;
        var e = 0x5;

        return a + b + c + d + e;
    }

    function shortBlock() {
        var a = 0x1;
        var b = 0x2;
        var c = 0x3;
        var d = 0x4;

        return a + b + c + d;
    }

    function emptyBlock() {
        if (false) {}

        var a = 0x1;
        var b = 0x2;
        var c = 0x3;
        var d = 0x4;
        var e = 0x5;

        return a + b + c + d + e;
    }

    function loopWithBreak() {
        var collected = [];
        var marker = 'v';
        var limit = 0x8;
        var index = 0x0;
        var stopped = false;

        while (index < limit) {
            if (index === 0x5) {
                stopped = true;
                break;
            }

            collected.push(marker + index);
            index++;
        }

        return {
            collected: collected,
            stopped: stopped,
            index: index
        };
    }

    function loopWithContinue() {
        var collected = [];
        var marker = 'c';
        var limit = 0x6;
        var index = 0x0;
        var skipped = 0x0;

        while (index < limit) {
            var current = index;
            index++;

            if (current % 0x2 === 0x0) {
                skipped++;
                continue;
            }

            collected.push(marker + current);
        }

        return {
            collected: collected,
            skipped: skipped
        };
    }

    function reserveOne() {
        var a = 0x1;
        var b = 0x2;
        var c = 0x3;
        var d = 0x4;
        var e = 0x5;

        return a + b + c + d + e;
    }

    function reserveTwo() {
        var a = 0x1;
        var b = 0x2;
        var c = 0x3;
        var d = 0x4;
        var e = 0x5;

        return a + b + c + d + e;
    }

    globalThis.__dcicffInjectionBoundary = {
        eligible: eligibleBlock(),
        short: shortBlock(),
        empty: emptyBlock(),
        breakLoop: loopWithBreak(),
        continueLoop: loopWithContinue(),
        reserves: reserveOne() + reserveTwo()
    };
})();
