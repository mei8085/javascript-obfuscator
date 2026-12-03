(function () {
    function outer(start) {
        var outerStep1 = start;
        var outerStep2 = outerStep1 + 0x1;
        var outerStep3 = outerStep2 + 0x1;
        var outerStep4 = outerStep3 + 0x1;
        var outerStep5 = outerStep4 + 0x1;

        function middle(factor) {
            var middleStep1 = factor * 0x2;
            var middleStep2 = middleStep1 + outerStep5;
            var middleStep3 = middleStep2 + 0x1;
            var middleStep4 = middleStep3 + 0x1;
            var middleStep5 = middleStep4 + 0x1;

            function inner(offset) {
                var innerStep1 = offset;
                var innerStep2 = innerStep1 + middleStep5;
                var innerStep3 = innerStep2 + 0x1;
                var innerStep4 = innerStep3 + 0x1;
                var innerStep5 = innerStep4 + 0x1;

                return innerStep5;
            }

            return inner(0x3) + middleStep5;
        }

        function sibling() {
            var siblingStep1 = outerStep5;
            var siblingStep2 = siblingStep1 + 0x1;
            var siblingStep3 = siblingStep2 + 0x1;
            var siblingStep4 = siblingStep3 + 0x1;
            var siblingStep5 = siblingStep4 + 0x1;

            return siblingStep5;
        }

        return middle(0x4) + sibling() + outerStep5;
    }

    function neighbor(value) {
        var neighborStep1 = value;
        var neighborStep2 = neighborStep1 + 0x1;
        var neighborStep3 = neighborStep2 + 0x1;
        var neighborStep4 = neighborStep3 + 0x1;
        var neighborStep5 = neighborStep4 + 0x1;

        return neighborStep5;
    }

    function extraOne(value) {
        var step1 = value;
        var step2 = step1 + 0x1;
        var step3 = step2 + 0x1;
        var step4 = step3 + 0x1;
        var step5 = step4 + 0x1;

        return step5;
    }

    function extraTwo(value) {
        var step1 = value;
        var step2 = step1 + 0x1;
        var step3 = step2 + 0x1;
        var step4 = step3 + 0x1;
        var step5 = step4 + 0x1;

        return step5;
    }

    function extraThree(value) {
        var step1 = value;
        var step2 = step1 + 0x1;
        var step3 = step2 + 0x1;
        var step4 = step3 + 0x1;
        var step5 = step4 + 0x1;

        return step5;
    }

    function extraFour(value) {
        var step1 = value;
        var step2 = step1 + 0x1;
        var step3 = step2 + 0x1;
        var step4 = step3 + 0x1;
        var step5 = step4 + 0x1;

        return step5;
    }

    globalThis.__dcicffNestedFunctions = {
        outer: outer(0xa),
        neighbor: neighbor(0x14),
        extra: extraOne(0x1e) + extraTwo(0x28) + extraThree(0x32) + extraFour(0x3c)
    };
})();
