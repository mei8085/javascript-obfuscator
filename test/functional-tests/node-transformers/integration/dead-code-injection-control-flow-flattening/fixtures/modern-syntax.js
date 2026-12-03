(function () {
    function modern(user, items) {
        var name = user?.profile?.name ?? 'anonymous';
        var city = user?.profile?.address?.city?.toUpperCase?.() ?? 'unknown';
        var greeting = `hello-${name}-in-${city}`;
        var merged = { ...user?.profile, tagged: true };
        var [first, ...rest] = items;
        var doubled = first * 0x2;
        var joined = rest.join('|');

        return {
            greeting: greeting,
            merged: merged,
            doubled: doubled,
            joined: joined
        };
    }

    function arrowHost(values) {
        var mapper = (value) => value?.nested ?? 0x0;
        var mapped = values.map(mapper);
        var filtered = values.filter((value) => value?.active === true);
        var summed = mapped.reduce((acc, value) => acc + value, 0x0);
        var snapshot = [...mapped, ...filtered.map((value) => value?.nested ?? 0x0)];
        var total = snapshot.length + summed;

        return {
            mapped: mapped,
            summed: summed,
            snapshot: snapshot,
            total: total
        };
    }

    function loopHost(entries) {
        var collected = [];
        var counter = 0x0;
        var marker = 'item';
        var weighted = 0x0;
        var done = 'finished';

        for (const entry of entries) {
            const { id, ...remaining } = entry;
            var piece = `${marker}-${id}-${remaining.kind ?? 'none'}`;

            collected.push(piece);
            counter++;
            weighted += id * 0x2;
        }

        return {
            collected: collected,
            counter: counter,
            weighted: weighted,
            done: done
        };
    }

    function supplyOne() {
        var v1 = 0x1;
        var v2 = v1 + 0x1;
        var v3 = v2 + 0x1;
        var v4 = v3 + 0x1;
        var v5 = v4 + 0x1;

        return v5;
    }

    function supplyTwo() {
        var v1 = 0x2;
        var v2 = v1 + 0x1;
        var v3 = v2 + 0x1;
        var v4 = v3 + 0x1;
        var v5 = v4 + 0x1;

        return v5;
    }

    function supplyThree() {
        var v1 = 0x3;
        var v2 = v1 + 0x1;
        var v3 = v2 + 0x1;
        var v4 = v3 + 0x1;
        var v5 = v4 + 0x1;

        return v5;
    }

    globalThis.__dcicffModernSyntax = {
        modern: modern(
            { profile: { name: 'jo', address: { city: 'paris' }, role: 'admin' } },
            [0xa, 0xb, 0xc]
        ),
        modernFallback: modern(null, [0x1, 0x2]),
        arrows: arrowHost([
            { nested: 0x4, active: true },
            { nested: 0x5, active: false },
            { nested: 0x6, active: true }
        ]),
        loops: loopHost([
            { id: 0x1, kind: 'a' },
            { id: 0x2 },
            { id: 0x3, kind: 'c' }
        ]),
        supplies: supplyOne() + supplyTwo() + supplyThree()
    };
})();
