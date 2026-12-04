import { useState } from "react";

function App() {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("hybrid");
  const [category, setCategory] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [smartParse, setSmartParse] = useState(true);
  const [results, setResults] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  // Streaming AI Recommendation State
  const [aiAdvice, setAiAdvice] = useState("");
  const [streamingAdvice, setStreamingAdvice] = useState(false);

  const streamRecommendation = async (searchQuery, topProducts) => {
    if (!topProducts || topProducts.length === 0) return;
    setAiAdvice("");
    setStreamingAdvice(true);

    try {
      const response = await fetch("http://localhost:5001/api/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: searchQuery,
          products: topProducts.slice(0, 3),
        }),
      });

      if (!response.ok) return;

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n");

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const payload = line.slice(6).trim();
            if (payload === "[DONE]") break;
            try {
              const parsed = JSON.parse(payload);
              if (parsed.text) {
                setAiAdvice((prev) => prev + parsed.text);
              }
            } catch {
              // Ignore partial JSON chunks
            }
          }
        }
      }
    } catch (err) {
      console.error("Stream error:", err);
    } finally {
      setStreamingAdvice(false);
    }
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;

    setLoading(true);
    setAiAdvice("");
    setErrorMsg("");

    try {
      const url = new URL("http://localhost:5001/api/search");
      url.searchParams.set("q", query.slice(0, 100));
      url.searchParams.set("mode", mode);
      url.searchParams.set("smartParse", String(smartParse));
      url.searchParams.set("limit", "6");
      if (category) url.searchParams.set("category", category);
      if (maxPrice) url.searchParams.set("maxPrice", maxPrice);

      const res = await fetch(url);
      const data = await res.json();

      if (!res.ok) {
        setErrorMsg(data.error || "Search request failed.");
        return;
      }

      const matchedProducts = data.results || [];
      setResults(matchedProducts);
      setMeta({
        latencyMs: data.latencyMs,
        cache: data.cache,
        filters: data.filters,
        effectiveQuery: data.effectiveQuery,
        intentType: data.intentType,
        weights: data.weights,
      });

      if (matchedProducts.length > 0) {
        streamRecommendation(query, matchedProducts);
      }
    } catch (err) {
      setErrorMsg("Cannot connect to backend. Make sure server.js is running on port 5001.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: "860px", margin: "30px auto", fontFamily: "sans-serif", padding: "20px" }}>
      <h2>🛒 AI E-Commerce Semantic & Hybrid Search</h2>
      <p style={{ color: "#555" }}>
        Dynamic Weighted RRF • AI Filter Parser • Embedding Cache • Streaming Shopping Assistant
      </p>

      {/* Search & Filter Form */}
      <form onSubmit={handleSearch} style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
        <input
          type="text"
          maxLength={100}
          style={{ flex: "1 1 300px", padding: "12px", fontSize: "15px", borderRadius: "6px", border: "1px solid #ccc" }}
          placeholder="Try: 'gift for software developer' or 'Keychron K2'"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <select
          value={mode}
          onChange={(e) => setMode(e.target.value)}
          style={{ padding: "12px", fontSize: "15px", borderRadius: "6px", border: "1px solid #ccc" }}
        >
          <option value="hybrid">Hybrid (Weighted RRF)</option>
          <option value="semantic">Semantic (Vector)</option>
          <option value="keyword">Keyword (Lexical)</option>
        </select>

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          style={{ padding: "12px", fontSize: "15px", borderRadius: "6px", border: "1px solid #ccc" }}
        >
          <option value="">Auto / All Categories</option>
          <option value="Electronics">Electronics</option>
          <option value="Footwear">Footwear</option>
          <option value="Accessories">Accessories</option>
          <option value="Fitness">Fitness</option>
          <option value="Kitchen">Kitchen</option>
        </select>

        <input
          type="text"
          inputMode="numeric"
          style={{ width: "130px", padding: "12px", fontSize: "15px", borderRadius: "6px", border: "1px solid #ccc" }}
          placeholder="Max Price (₹)"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value.replace(/\D/g, ""))}
        />

        <button
          type="submit"
          disabled={loading}
          style={{
            padding: "12px 24px",
            fontSize: "15px",
            backgroundColor: "#007bff",
            color: "white",
            border: "none",
            borderRadius: "6px",
            cursor: "pointer",
            fontWeight: "bold",
          }}
        >
          {loading ? "Searching..." : "Search"}
        </button>
      </form>

      {/* AI Smart Parser Toggle */}
      <div style={{ marginBottom: "18px", fontSize: "14px" }}>
        <label style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "8px" }}>
          <input
            type="checkbox"
            checked={smartParse}
            onChange={(e) => setSmartParse(e.target.checked)}
          />
          <span>
            <strong>AI Smart Query Parser & Dynamic RRF Weighting</strong>
          </span>
        </label>
      </div>

      {/* Inline Error Banner (Replaces Browser Alert) */}
      {errorMsg && (
        <div
          style={{
            marginBottom: "16px",
            padding: "12px 14px",
            backgroundColor: "#f8d7da",
            border: "1px solid #f5c6cb",
            borderRadius: "6px",
            color: "#721c24",
            fontSize: "14px",
          }}
        >
          ⚠️ {errorMsg}
        </div>
      )}

      {/* Latency, Cache, Intent & Dynamic Weights Status Bar */}
      {meta && (
        <div style={{ marginBottom: "16px", padding: "12px 14px", backgroundColor: "#eef6ff", borderRadius: "6px", fontSize: "14px", color: "#004085", lineHeight: "1.6" }}>
          <div>
            Found <strong>{results.length}</strong> products using <strong>{mode.toUpperCase()}</strong> in{" "}
            <strong>{meta.latencyMs} ms</strong>{" "}
            <span
              style={{
                marginLeft: "8px",
                padding: "2px 8px",
                borderRadius: "12px",
                fontSize: "12px",
                fontWeight: "bold",
                backgroundColor: meta.cache?.embeddingHit ? "#d4edda" : "#fff3cd",
                color: meta.cache?.embeddingHit ? "#155724" : "#856404",
              }}
            >
              {meta.cache?.embeddingHit ? "⚡ CACHE HIT" : "🌐 API CALL"}
            </span>
          </div>

          <div style={{ fontSize: "13px", marginTop: "4px" }}>
            <strong>Core Query:</strong> "{meta.effectiveQuery}" |{" "}
            <strong>Intent:</strong> {meta.intentType?.toUpperCase()}
            {meta.weights && (
              <>
                {" "}(Vector: {meta.weights.vector * 100}% / Keyword: {meta.weights.keyword * 100}%)
              </>
            )}{" "}
            | <strong>Category:</strong> {meta.filters?.category || "None"} |{" "}
            <strong>Max Price:</strong> {meta.filters?.maxPrice ? `₹${meta.filters.maxPrice}` : "None"}
          </div>
        </div>
      )}

      {/* Streaming AI Shopping Recommendation Box */}
      {(aiAdvice || streamingAdvice) && (
        <div
          style={{
            marginBottom: "20px",
            padding: "14px 16px",
            backgroundColor: "#f8f9fa",
            borderLeft: "4px solid #28a745",
            borderRadius: "6px",
            color: "#222",
            lineHeight: "1.6",
          }}
        >
          <div style={{ fontWeight: "bold", color: "#28a745", marginBottom: "6px", fontSize: "14px" }}>
            ✨ AI Shopping Assistant {streamingAdvice ? "(Analyzing top matches...)" : ""}
          </div>
          <div style={{ fontSize: "15px" }}>{aiAdvice}</div>
        </div>
      )}

      {/* Product Cards Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: "15px" }}>
        {results.map((item) => (
          <div
            key={item.sku}
            style={{
              border: "1px solid #e0e0e0",
              borderRadius: "8px",
              padding: "16px",
              backgroundColor: "#fff",
              boxShadow: "0 2px 4px rgba(0,0,0,0.04)",
              color: "#222",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "#666", marginBottom: "6px" }}>
              <span>{item.category} • {item.brand}</span>
              <span style={{ fontWeight: "bold", color: "#007bff" }}>{item.sku}</span>
            </div>

            <h4 style={{ margin: "6px 0", fontSize: "16px" }}>{item.name}</h4>

            <div style={{ fontSize: "18px", fontWeight: "bold", color: "#28a745", margin: "8px 0" }}>
              ₹{item.price.toLocaleString("en-IN")}
            </div>

            <div style={{ fontSize: "12px", color: "#555", marginTop: "10px", paddingTop: "8px", borderTop: "1px solid #eee" }}>
              {item.rrfScore ? (
                <>
                  Match: <strong>{item.source}</strong> | Weighted RRF: <strong>{item.rrfScore.toFixed(4)}</strong>
                </>
              ) : (
                <>
                  Score: <strong>{item.score?.toFixed(4)}</strong>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;