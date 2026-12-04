const API_URL = "http://localhost:5001/api/search";

// Test queries with expected SKU (Ground Truth)
const testCases = [
    {
        query: "gift for a software programmer",
        expectedSkus: ["TECH-005", "TECH-006"], // Keychron Keyboard, Logitech Mouse (No exact words in query!)
        type: "Conceptual / Intent",
    },
    {
        query: "keep my coffee warm during office hours",
        expectedSkus: ["KIT-001"], // Milton Thermosteel Flask
        type: "Conceptual / Intent",
    },
    {
        query: "affordable shoes for morning jog",
        params: { maxPrice: 2000 },
        expectedSkus: ["SHOE-003"], // Campus Running Shoes (INR 1499)
        type: "Semantic + Price Filter",
    },
    {
        query: "noise cancelling headphones for flight travel",
        expectedSkus: ["TECH-001"], // Sony WH-1000XM5
        type: "Semantic + Exact",
    },
    {
        query: "Keychron K2",
        expectedSkus: ["TECH-005"], // Exact brand/model lookup
        type: "Exact SKU/Brand",
    },
    {
        query: "Boldfit",
        expectedSkus: ["FIT-001"], // Exact brand lookup
        type: "Exact SKU/Brand",
    },
    {
        query: "waterproof watch for marathon and swimming",
        expectedSkus: ["TECH-003", "TECH-004"], // Garmin, Noise
        type: "Semantic + Attribute",
    },
    {
        query: "post gym muscle recovery drink",
        expectedSkus: ["FIT-002"], // MuscleBlaze Whey
        type: "Conceptual / Intent",
    },
];

async function runBenchmark() {
    const modes = ["keyword", "semantic", "hybrid"];
    const stats = {
        keyword: { hitsAt3: 0, mrrSum: 0, totalLatency: 0 },
        semantic: { hitsAt3: 0, mrrSum: 0, totalLatency: 0 },
        hybrid: { hitsAt3: 0, mrrSum: 0, totalLatency: 0 },
    };

    console.log("\n=== Running E-Commerce Search Benchmark (Top-3 Evaluation) ===\n");

    for (const tc of testCases) {
        console.log(`Query: "${tc.query}" [${tc.type}]`);

        for (const mode of modes) {
            const url = new URL(API_URL);
            url.searchParams.set("q", tc.query);
            url.searchParams.set("mode", mode);
            url.searchParams.set("limit", "3");
            if (tc.params?.maxPrice) {
                url.searchParams.set("maxPrice", tc.params.maxPrice);
            }

            const res = await fetch(url);
            const data = await res.json();
            const topSkus = data.results.map((r) => r.sku);

            stats[mode].totalLatency += data.latencyMs;

            // Check Recall@3 (Did at least one expected SKU appear in Top 3?)
            const hit = topSkus.some((sku) => tc.expectedSkus.includes(sku));
            if (hit) stats[mode].hitsAt3 += 1;

            // Calculate Reciprocal Rank (1 / rank of first relevant item)
            const firstRankIndex = topSkus.findIndex((sku) => tc.expectedSkus.includes(sku));
            const rr = firstRankIndex !== -1 ? 1 / (firstRankIndex + 1) : 0;
            stats[mode].mrrSum += rr;

            console.log(
                `  - ${mode.padEnd(8)} | ${String(data.latencyMs).padStart(6)} ms | Top-3: [${topSkus.join(", ")}] | ${hit ? "PASS" : "MISS"}`
            );
        }
        console.log("");
    }

    const total = testCases.length;
    const summaryTable = modes.map((mode) => ({
        Mode: mode.toUpperCase(),
        "Recall@3 (%)": `${((stats[mode].hitsAt3 / total) * 100).toFixed(1)}% (${stats[mode].hitsAt3}/${total})`,
        "MRR (Mean Reciprocal Rank)": (stats[mode].mrrSum / total).toFixed(3),
        "Avg Latency (ms)": `${(stats[mode].totalLatency / total).toFixed(1)} ms`,
    }));

    console.log("=== FINAL BENCHMARK SUMMARY ===");
    console.table(summaryTable);
}

runBenchmark();