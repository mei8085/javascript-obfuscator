(function () {
    function first() {
        var a = 0x1;
        var b = 0x2;
        var c = 0x3;
        var d = 0x4;
        var e = 0x5;

        return a + b + c + d + e;
    }

    function second() {
        var a = 0x6;
        var b = 0x7;
        var c = 0x8;
        var d = 0x9;
        var e = 0xa;

        return a + b + c + d + e;
    }

    function third() {
        var a = 0xb;
        var b = 0xc;
        var c = 0xd;
        var d = 0xe;
        var e = 0xf;

        return a + b + c + d + e;
    }

    function fourth() {
        var a = 0x10;
        var b = 0x11;
        var c = 0x12;
        var d = 0x13;
        var e = 0x14;

        return a + b + c + d + e;
    }

    function fifth() {
        var a = 0x15;
        var b = 0x16;
        var c = 0x17;
        var d = 0x18;
        var e = 0x19;

        return a + b + c + d + e;
    }

    function sixth() {
        var a = 0x1a;
        var b = 0x1b;
        var c = 0x1c;
        var d = 0x1d;
        var e = 0x1e;

        return a + b + c + d + e;
    }

    globalThis.__dcicffBasicCombination = first() + second() + third() + fourth() + fifth() + sixth();
})();
