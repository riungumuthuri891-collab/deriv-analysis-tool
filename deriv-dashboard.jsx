import React, { useState, useEffect, useRef, useCallback } from 'react';
import { LineChart, Line, ResponsiveContainer, YAxis } from 'recharts';

const SYMBOLS = [
  { code: 'R_10', label: 'Volatility 10' },
  { code: 'R_25', label: 'Volatility 25' },
  { code: 'R_50', label: 'Volatility 50' },
  { code: 'R_75', label: 'Volatility 75' },
  { code: 'R_100', label: 'Volatility 100' },
  { code: 'BOOM500', label: 'Boom 500' },
  { code: 'BOOM1000', label: 'Boom 1000' },
  { code: 'CRASH500', label: 'Crash 500' },
  { code: 'CRASH1000', label: 'Crash 1000' },
];

const MAX_TICKS = 120;
const MAX_DIGIT_WINDOW = 200;

function lastDigit(quote, pip) {
  // pip is the decimal precision the symbol quotes at
  const str = quote.toFixed(pip);
  return parseInt(str[str.length - 1], 10);
}

export default function DerivDashboard() {
  const [symbol, setSymbol] = useState('R_100');
  const [status, setStatus] = useState('connecting'); // connecting | live | error | closed
  const [ticks, setTicks] = useState([]); // {epoch, quote}
  const [digits, setDigits] = useState([]); // last N digits
  const [pip, setPip] = useState(2);
  const [tickRate, setTickRate] = useState(0);
  const wsRef = useRef(null);
  const tickTimesRef = useRef([]);
  const reconnectTimer = useRef(null);

  const connect = useCallback((sym) => {
    setStatus('connecting');
    setTicks([]);
    setDigits([]);
    tickTimesRef.current = [];

    if (wsRef.current) {
      try { wsRef.current.close(); } catch (e) {}
    }

    let ws;
    try {
      ws = new WebSocket('wss://ws.derivws.com/websockets/v3?app_id=1089');
    } catch (e) {
      setStatus('error');
      return;
    }
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ ticks: sym, subscribe: 1 }));
    };

    ws.onmessage = (msg) => {
      try {
        const data = JSON.parse(msg.data);
        if (data.error) {
          setStatus('error');
          return;
        }
        if (data.msg_type === 'tick' && data.tick) {
          setStatus('live');
          const t = data.tick;
          const quotePip = t.pip_size !== undefined ? t.pip_size : 2;
          setPip(quotePip);
          const digit = lastDigit(t.quote, quotePip);

          const now = Date.now();
          tickTimesRef.current.push(now);
          tickTimesRef.current = tickTimesRef.current.filter((ts) => now - ts < 10000);
          setTickRate(tickTimesRef.current.length / 10);

          setTicks((prev) => {
            const next = [...prev, { epoch: t.epoch, quote: t.quote }];
            return next.length > MAX_TICKS ? next.slice(next.length - MAX_TICKS) : next;
          });
          setDigits((prev) => {
            const next = [...prev, digit];
            return next.length > MAX_DIGIT_WINDOW ? next.slice(next.length - MAX_DIGIT_WINDOW) : next;
          });
        }
      } catch (e) {
        // ignore malformed frame
      }
    };

    ws.onerror = () => setStatus('error');
    ws.onclose = () => {
      setStatus((s) => (s === 'live' || s === 'connecting' ? 'closed' : s));
    };
  }, []);

  useEffect(() => {
    connect(symbol);
    return () => {
      if (wsRef.current) {
        try { wsRef.current.close(); } catch (e) {}
      }
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
    };
  }, [symbol, connect]);

  const currentQuote = ticks.length ? ticks[ticks.length - 1].quote : null;
  const prevQuote = ticks.length > 1 ? ticks[ticks.length - 2].quote : null;
  const direction = currentQuote !== null && prevQuote !== null
    ? (currentQuote > prevQuote ? 'up' : currentQuote < prevQuote ? 'down' : 'flat')
    : 'flat';

  const digitCounts = Array(10).fill(0);
  digits.forEach((d) => digitCounts[d]++);
  const maxCount = Math.max(1, ...digitCounts);

  const evenCount = digits.filter((d) => d % 2 === 0).length;
  const oddCount = digits.length - evenCount;

  // consecutive streak of same parity ending at most recent digit
  let streakParity = null;
  let streakLen = 0;
  for (let i = digits.length - 1; i >= 0; i--) {
    const parity = digits[i] % 2 === 0 ? 'even' : 'odd';
    if (streakParity === null) {
      streakParity = parity;
      streakLen = 1;
    } else if (parity === streakParity) {
      streakLen++;
    } else break;
  }

  // simple volatility measure: stddev of last 30 returns as % of price
  let volatility = null;
  if (ticks.length > 5) {
    const window = ticks.slice(-30);
    const returns = [];
    for (let i = 1; i < window.length; i++) {
      returns.push((window[i].quote - window[i - 1].quote) / window[i - 1].quote);
    }
    const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
    const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length;
    volatility = Math.sqrt(variance) * 10000; // scaled to bps for readability
  }

  const chartData = ticks.map((t, i) => ({ i, quote: t.quote }));

  const statusColor = status === 'live' ? '#4FD1E8' : status === 'connecting' ? '#FFB020' : '#E85D5D';
  const statusLabel = { live: 'LIVE', connecting: 'CONNECTING', error: 'ERROR', closed: 'DISCONNECTED' }[status];

  return (
    <div style={{
      fontFamily: "'IBM Plex Sans', sans-serif",
      background: '#0B0E13',
      color: '#E7ECF2',
      minHeight: '100vh',
      padding: '20px',
      boxSizing: 'border-box',
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
        .mono { font-family: 'IBM Plex Mono', monospace; }
        .panel {
          background: #141A24;
          border: 1px solid #232B38;
          border-radius: 6px;
          padding: 16px;
        }
        .label {
          font-size: 11px;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #7A8699;
          margin-bottom: 8px;
        }
        select {
          background: #1A2230;
          color: #E7ECF2;
          border: 1px solid #2C3646;
          border-radius: 4px;
          padding: 8px 12px;
          font-family: 'IBM Plex Mono', monospace;
          font-size: 13px;
        }
        @media (max-width: 700px) {
          .grid-main { grid-template-columns: 1fr !important; }
        }
      `}</style>

      {/* Header bar */}
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        marginBottom: '18px', flexWrap: 'wrap', gap: '12px',
      }}>
        <div>
          <div style={{ fontSize: '20px', fontWeight: 600, letterSpacing: '0.01em' }}>
            Synthetic Index Instrument Panel
          </div>
          <div style={{ fontSize: '12px', color: '#7A8699', marginTop: '2px' }}>
            Live tick telemetry &amp; digit statistics — descriptive only, not predictive
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>
            {SYMBOLS.map((s) => (
              <option key={s.code} value={s.code}>{s.label}</option>
            ))}
          </select>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{
              width: '8px', height: '8px', borderRadius: '50%',
              background: statusColor,
              boxShadow: status === 'live' ? `0 0 8px ${statusColor}` : 'none',
            }} />
            <span className="mono" style={{ fontSize: '11px', color: statusColor, letterSpacing: '0.05em' }}>
              {statusLabel}
            </span>
          </div>
        </div>
      </div>

      {/* Oscilloscope trace — signature element */}
      <div className="panel" style={{ marginBottom: '16px', height: '140px', position: 'relative' }}>
        <div className="label">Live Tick Trace — {symbol}</div>
        {chartData.length > 1 ? (
          <ResponsiveContainer width="100%" height={90}>
            <LineChart data={chartData}>
              <YAxis domain={['dataMin', 'dataMax']} hide />
              <Line
                type="monotone"
                dataKey="quote"
                stroke="#FFB020"
                strokeWidth={1.5}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div style={{ color: '#7A8699', fontSize: '13px', paddingTop: '30px', textAlign: 'center' }}>
            Waiting for ticks…
          </div>
        )}
        {currentQuote !== null && (
          <div style={{
            position: 'absolute', top: '16px', right: '16px', textAlign: 'right',
          }}>
            <div className="mono" style={{
              fontSize: '26px', fontWeight: 600,
              color: direction === 'up' ? '#4FD1E8' : direction === 'down' ? '#E85D5D' : '#E7ECF2',
            }}>
              {currentQuote.toFixed(pip)}
            </div>
            <div className="mono" style={{ fontSize: '11px', color: '#7A8699' }}>
              {tickRate.toFixed(1)} ticks/sec
            </div>
          </div>
        )}
      </div>

      {/* Main grid */}
      <div className="grid-main" style={{
        display: 'grid', gridTemplateColumns: '1.3fr 1fr 1fr', gap: '16px',
      }}>
        {/* Digit frequency */}
        <div className="panel">
          <div className="label">Last-Digit Frequency (last {digits.length} ticks)</div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px', height: '110px', marginTop: '10px' }}>
            {digitCounts.map((count, d) => (
              <div key={d} style={{ flex: 1, textAlign: 'center' }}>
                <div style={{
                  height: `${(count / maxCount) * 80}px`,
                  background: d % 2 === 0 ? '#4FD1E8' : '#FFB020',
                  borderRadius: '2px 2px 0 0',
                  transition: 'height 0.2s ease',
                }} />
                <div className="mono" style={{ fontSize: '11px', color: '#7A8699', marginTop: '4px' }}>{d}</div>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '14px', fontSize: '12px' }}>
            <span style={{ color: '#4FD1E8' }} className="mono">Even {digits.length ? Math.round((evenCount / digits.length) * 100) : 0}%</span>
            <span style={{ color: '#FFB020' }} className="mono">Odd {digits.length ? Math.round((oddCount / digits.length) * 100) : 0}%</span>
          </div>
          <div style={{ marginTop: '10px', fontSize: '11px', color: '#7A8699', lineHeight: 1.5 }}>
            Uniform ~10% per digit is expected by design. Sustained deviation usually means the sample is still small, not a signal.
          </div>
        </div>

        {/* Streak + volatility */}
        <div className="panel">
          <div className="label">Current Streak</div>
          <div className="mono" style={{ fontSize: '32px', fontWeight: 600, color: streakParity === 'even' ? '#4FD1E8' : '#FFB020' }}>
            {streakLen || '—'}
          </div>
          <div style={{ fontSize: '13px', color: '#7A8699', marginBottom: '18px' }}>
            consecutive {streakParity || 'digits'}
          </div>

          <div className="label">Volatility (bps, 30-tick window)</div>
          <div className="mono" style={{ fontSize: '28px', fontWeight: 600 }}>
            {volatility !== null ? volatility.toFixed(2) : '—'}
          </div>
          <div style={{
            marginTop: '8px', height: '6px', borderRadius: '3px', background: '#232B38', overflow: 'hidden',
          }}>
            <div style={{
              height: '100%',
              width: `${Math.min(100, (volatility || 0) * 8)}%`,
              background: 'linear-gradient(90deg, #4FD1E8, #FFB020)',
              transition: 'width 0.3s ease',
            }} />
          </div>
        </div>

        {/* Session info */}
        <div className="panel">
          <div className="label">Session</div>
          <div style={{ fontSize: '13px', lineHeight: 2 }}>
            <div className="mono">Ticks received: {digits.length < MAX_DIGIT_WINDOW ? digits.length : `${MAX_DIGIT_WINDOW}+`}</div>
            <div className="mono">Symbol: {symbol}</div>
            <div className="mono">Quote precision: {pip} dp</div>
          </div>
          <div style={{ marginTop: '16px', padding: '10px', background: '#1A1410', border: '1px solid #3A2A10', borderRadius: '4px' }}>
            <div style={{ fontSize: '11px', color: '#FFB020', lineHeight: 1.5 }}>
              Synthetic indices run on a published RNG. These stats describe what already happened — they are not forecasts of the next tick.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
