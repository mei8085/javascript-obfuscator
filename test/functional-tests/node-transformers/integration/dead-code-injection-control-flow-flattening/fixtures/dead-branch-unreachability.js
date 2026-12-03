(function () {
    function accumulator(start) {
        var state = start;
        var first = state + 0x1;
        var second = first + 0x1;
        var third = second + 0x1;
        var fourth = third + 0x1;
        var fifth = fourth + 0x1;

        return {
            state: state,
            result: fifth
        };
    }

    function sideEffectHost(marker) {
        var log = [];
        var step1 = marker + '-1';
        var step2 = marker + '-2';
        var step3 = marker + '-3';
        var step4 = marker + '-4';
        var step5 = marker + '-5';

        log.push(step1);
        log.push(step2);
        log.push(step3);
        log.push(step4);
        log.push(step5);

        return log;
    }

    function supplierOne() {
        var a = 0x1;
        var b = 0x2;
        var c = 0x3;
        var d = 0x4;
        var e = 0x5;

        return a + b + c + d + e;
    }

    function supplierTwo() {
        var a = 0x6;
        var b = 0x7;
        var c = 0x8;
        var d = 0x9;
        var e = 0xa;

        return a + b + c + d + e;
    }

    function supplierThree() {
        var a = 0xb;
        var b = 0xc;
        var c = 0xd;
        var d = 0xe;
        var e = 0xf;

        return a + b + c + d + e;
    }

    function supplierFour() {
        var a = 0x10;
        var b = 0x11;
        var c = 0x12;
        var d = 0x13;
        var e = 0x14;

        return a + b + c + d + e;
    }

    function supplierFive() {
        var a = 0x15;
        var b = 0x16;
        var c = 0x17;
        var d = 0x18;
        var e = 0x19;

        return a + b + c + d + e;
    }

    globalThis.__dcicffDeadBranch = {
        accumulations: [accumulator(0x0), accumulator(0xa), accumulator(0x14)],
        sideEffects: sideEffectHost('trace'),
        supplies: supplierOne() + supplierTwo() + supplierThree() + supplierFour() + supplierFive()
    };
})();
