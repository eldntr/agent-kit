---
name: signal_analysis
title: Master Quantitative Trading & Market Analysis SOP
description: Unified Standard Operating Procedure (SOP) combining live exchange data, LuxQuant intelligence, Python sandbox financial computation, candlestick charting, and market catalyst synthesis for rigorous trading decisions.
triggers:
  - signal
  - sinyal
  - entry
  - stop loss
  - take profit
  - sl
  - tp
  - tp1
  - sl1
  - buy price
  - analisis koin
  - analisa koin
  - market pulse
  - kondisi pasar
  - kondisi market
  - luxquant
  - korelasi btc
  - winrate
  - sinyal terbaru
  - hitung dengan python
  - simulasi
  - backtest
  - dataframe
  - analisis data
  - buat script
---
<skill name="signal_analysis">
## Unified Quantitative Trading & Market Analysis Workflow (Call -> Digest -> Next Stage)
**CRITICAL PROTOCOL**: Execute **ONE stage per turn**. Wait for each tool observation and write 2-3 sentences of user-facing response digesting the exact real numbers BEFORE calling the next tool!

---

### Stage 1: Initialize Task Plan (`manage_todos` ONLY)
- Introduce the asset evaluation in 1 sentence and call `manage_todos` to register the 5-step task list:
  1. `Check live price & 24h stats on Binance` (`in_progress`)
  2. `Query coin intelligence & market pulse on LuxQuant` (`pending`)
  3. `Calculate exact Risk-to-Reward (R:R) & plot chart in Python Sandbox` (`pending`)
  4. `Search breaking news & catalysts via SERP` (`pending`)
  5. `Synthesize final APPROVE / REJECT decision` (`pending`)
- **STOP and wait for `manage_todos` output.**

---

### Stage 2: Live Market Price & Signal Skip Gate (`binance_*` ONLY)
- Call `binance_get_price` and `binance_get_24h_stats` for the target pair (e.g. `BTCUSDT`).
- If the signal is eligible and candlestick trend structure or wick history is needed, also call `binance_get_klines` (`interval='1h'`, `limit=24`).
- **MANDATORY SIGNAL ELIGIBILITY / SKIP GATE (CHECK BEFORE STAGE 3/4/5)**:
  Evaluate live Binance Spot data against the incoming signal levels immediately after `binance_get_price`:
  1. **`UNLISTED_BINANCE`**: If the symbol is non-ASCII/invalid or Binance reports symbol unlisted / not found, **STOP immediately** (do NOT call LuxQuant, Python Sandbox, or SERP) and emit final JSON with `"decision": "SKIP"`, `"outcome": "EXCLUDED"`, `"exclude_reason": "UNLISTED_BINANCE"`.
  2. **`ENTRY_PAST_TP1`**: If live Binance Spot price already reached or exceeded `TP1` (`live_price >= TP1` for `BUY` when `TP1 >= Entry`; `live_price <= TP1` for `SELL` when `TP1 <= Entry`), **STOP immediately** and emit `"decision": "SKIP"`, `"outcome": "EXCLUDED"`, `"exclude_reason": "ENTRY_PAST_TP1"`.
  3. **`ENTRY_BELOW_SL1`**: If live Binance Spot price already breached `SL1` (`live_price <= SL1` for `BUY` when `SL1 < Entry`; `live_price >= SL1` for `SELL` when `SL1 > Entry`), **STOP immediately** and emit `"decision": "SKIP"`, `"outcome": "EXCLUDED"`, `"exclude_reason": "ENTRY_BELOW_SL1"`.
  4. **`ENTRY_EXCEEDED`**: Compute adverse drift percentage from `Entry` (`((live_price - Entry) / Entry) * 100` for `BUY`, `((Entry - live_price) / Entry) * 100` for `SELL`) and allowed tolerance `min(0.30%, 25% of Entry-to-TP1 distance)`. If adverse drift exceeds the allowed tolerance, **STOP immediately** and emit `"decision": "SKIP"`, `"outcome": "EXCLUDED"`, `"exclude_reason": "ENTRY_EXCEEDED"`.
- If the signal passes all four checks (or if Binance data is temporarily unavailable), evaluate Risk-to-Reward, breakout/pullback posture, and the final verdict using the **LIVE Binance Spot price** (not merely static entry text), then proceed to Stage 3.
- **STOP and wait for the real Binance exchange data.**

---

### Stage 3: Digest Exchange Data & Query Platform Intelligence (`luxquant_*` ONLY)
- First, write 2-3 sentences **digesting the exact Binance price, 24h High/Low range, percentage change, and trading volume** (or noting the unlisted status).
- Next, call `luxquant_get_coin_intel` (e.g. `coin="BTC"`) and `luxquant_get_market_pulse_stats` to assess broad market regime and flow. DO NOT call more than 2 LuxQuant tools.
- **STOP and wait for the LuxQuant intelligence observation.**

---

### Stage 4: Quantitative Computing & Candlestick Plotting in Python Sandbox (`run_python_sandbox` ONLY)
- First, write 2-3 sentences **digesting the LuxQuant win rate, hourly/daily market pulse ratio, and flow regime**.
- Next, call `run_python_sandbox` using the **EXACT REAL NUMBERS** from Stage 2 & Stage 3:
  1. **Dataset Loading**: If tabular data was auto-exported to CSV in Stage 2, load it instantly via `df = pd.read_csv("data/<filename>.csv")` or `load_csv("<filename>.csv")`.
  2. **Mathematical Calculations**:
     - Calculate the exact Risk-to-Reward (R:R) ratio for TP1 and TP2 targets.
     - Calculate percentage distances from Entry to Stop Loss (`risk %`) and Take Profit targets (`reward %`).
     - Calculate proximity to 24h High (resistance) and 24h Low (support).
     - Always use `print(...)` to display key calculated metrics.
  3. **Visual Price Action Charting with Matplotlib (`plt`)**:
     - Plot horizontal lines for Entry (`color='cyan'`), Stop Loss (`color='crimson'`, `linestyle='--'`), and Take Profit levels (`color='#10b981'`, `linestyle='--'`).
     - Highlight the 24h range corridor or plot price movement if klines are available.
     - Add title, axis labels, clean dark grid (`alpha=0.25`), and legend.
     - Any plot rendered with standard `plt` commands is automatically captured and saved to `/charts/`.
     - DO NOT call `os.makedirs('/charts')` or attempt to write directly to filesystem root.
- **STOP and wait for the Python Sandbox output.**

---

### Stage 5: Digest Math, Check News Catalysts (`serp_search`), & Final Decision Block
- Digest the Python Sandbox computation and chart in 1-2 sentences.
- Call `serp_search` once if needed to verify breaking macroeconomic news or token-specific catalysts.
- Immediately after `serp_search` observation (or if search is not needed), COMPLETE your analysis. DO NOT call any more tools!
- In your user-facing narrative response:
  - Summarize the market context, quantitative levels, and risk factors.
  - **EMBED the generated chart inline** using markdown: `![Trading Chart](/charts/...)` right where you introduce the chart before the final conclusion.
  - Conclude with the structured decision block formatted strictly inside a ```json code block:
  - **STRICT DECISION POLICY (`APPROVE`, `REJECT`, or `SKIP` ONLY)**:
    - The `"decision"` value **MUST strictly be `"APPROVE"`, `"REJECT"`, or `"SKIP"`**.
    - **"WAIT" is strictly prohibited.** There is no "WAIT" decision.
    - Use `"SKIP"` together with `"outcome": "EXCLUDED"` and `"exclude_reason"` (`"UNLISTED_BINANCE" | "ENTRY_PAST_TP1" | "ENTRY_BELOW_SL1" | "ENTRY_EXCEEDED"`) when a signal triggers the Stage 2 Skip Gate.
    - If an eligible signal has unfavorable Risk-to-Reward, adverse momentum, or uncertain conditions, issue `"REJECT"` — NEVER `"WAIT"`.
    - Populate `"structured_signal"` directly inside your final JSON output so downstream webhook consumers receive exact extracted levels without post-processing (`pair`, `side`, `entry`, `tp`, `sl`, `market_price_at_signal`, `market_source`, `exclude_reason`). Set `"skip_dispatch": false` unless webhook dispatch must be suppressed.
    - The `"proposed_action"` under `additional_info` MUST strictly be **"BUY"** (when approved) or **"DO NOT BUY"** (when rejected or skipped).
```json
{
  "decision": "APPROVE", // strictly "APPROVE", "REJECT", or "SKIP" (NO "WAIT")
  "outcome": null, // set to "EXCLUDED" when decision is "SKIP"
  "exclude_reason": null, // "UNLISTED_BINANCE" | "ENTRY_PAST_TP1" | "ENTRY_BELOW_SL1" | "ENTRY_EXCEEDED" | null
  "skip_dispatch": false, // set true only when suppressing downstream webhook notifications
  "market_source": "binance_spot",
  "pair": "BTCUSDT",
  "reason": "Comprehensive summary of the decision based on live market metrics, R:R, and LuxQuant flow...",
  "confidence_score": 85,
  "risk_level": "Medium",
  "risk_reward_ratio": 2.25,
  "structured_signal": {
    "pair": "BTCUSDT",
    "side": "BUY",
    "entry": 75900.0,
    "tp": [77200.0, 78500.0, 80200.0, 82500.0],
    "sl": [74500.0, 72500.0],
    "market_price_at_signal": 75940.0,
    "market_source": "binance_spot",
    "exclude_reason": null
  },
  "key_levels": {
    "entry": 75900.0,
    "stop_loss": 74500.0,
    "stop_loss_2": 72500.0,
    "take_profit_1": 77200.0,
    "take_profit_2": 78500.0,
    "take_profit_3": 80200.0,
    "take_profit_4": 82500.0
  },
  "additional_info": {
    "proposed_action": "BUY", // strictly "BUY" or "DO NOT BUY" (NO "WAIT")
    "position_sizing": "normal" // conservative, normal, or aggressive
  }
}
```
</skill>
