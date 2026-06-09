#!/usr/bin/env node
'use strict';

const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');

const CONFIG_PATH = path.join(__dirname, 'config.json');
const DRY_RUN = process.argv.includes('--dry-run');
const FORCE = process.argv.includes('--force');

// Load config from env vars (GitHub Actions) or config.json (local)
function loadConfig() {
  if (process.env.GMAIL_APP_PASSWORD) {
    return {
      stocks: (process.env.STOCKS || 'TSLA,KEEL,VOO,QQQ,OKLO').split(',').map(s => s.trim()),
      email: {
        user: process.env.GMAIL_USER || 'uziweissman@gmail.com',
        appPassword: process.env.GMAIL_APP_PASSWORD,
        to: process.env.GMAIL_TO || 'uziweissman@gmail.com',
      },
    };
  }
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

// Guard against duplicate runs when both EDT and EST crons fire
function isInTimeWindow(mode) {
  if (FORCE) return true;
  const etNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const mins = etNow.getHours() * 60 + etNow.getMinutes();
  if (mode === 'open') return mins >= 565 && mins <= 625;   // 9:25–10:25 AM ET
  if (mode === 'close') return mins >= 955 && mins <= 1020; // 3:55–5:00 PM ET
  return true;
}

const US_HOLIDAYS_2026 = new Set([
  '2026-01-01', // New Year's Day
  '2026-01-19', // MLK Day
  '2026-02-16', // Presidents' Day
  '2026-04-03', // Good Friday
  '2026-05-25', // Memorial Day
  '2026-06-19', // Juneteenth
  '2026-07-03', // Independence Day (observed, since July 4 is Saturday)
  '2026-09-07', // Labor Day
  '2026-11-26', // Thanksgiving
  '2026-11-27', // Day after Thanksgiving (early close, still sends)
  '2026-12-25', // Christmas
]);

function isTradingDay() {
  const now = new Date();
  const dayET = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const weekday = dayET.getDay(); // 0=Sun, 6=Sat
  if (weekday === 0 || weekday === 6) return false;

  const dateStr = dayET.toISOString().slice(0, 10);
  if (US_HOLIDAYS_2026.has(dateStr)) return false;

  return true;
}

async function fetchStockData(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=2d`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const json = await res.json();
  if (json.chart.error) throw new Error(json.chart.error.description || 'Unknown error');

  const result = json.chart.result[0];
  const meta = result.meta;

  const price = meta.regularMarketPrice;
  const prevClose = meta.chartPreviousClose;
  const change = price - prevClose;
  const changePercent = (change / prevClose) * 100;

  return {
    symbol,
    price,
    prevClose,
    change,
    changePercent,
    volume: meta.regularMarketVolume ?? 0,
    high: meta.regularMarketDayHigh ?? price,
    low: meta.regularMarketDayLow ?? price,
    currency: meta.currency ?? 'USD',
    marketState: meta.marketState ?? 'UNKNOWN',
  };
}

function fmt(n, decimals = 2) {
  return n.toFixed(decimals);
}

function fmtVolume(n) {
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(1) + 'B';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return n.toString();
}

function buildHtml(mode, stocks, errors) {
  const now = new Date().toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'full', timeStyle: 'short' });
  const modeLabel = mode === 'open' ? '📈 פתיחת מסחר' : '📉 סיום מסחר';

  const rows = stocks.map((s, i) => {
    const bg = i % 2 === 0 ? '#f8fafc' : '#ffffff';
    const up = s.change >= 0;
    const color = up ? '#16a34a' : '#dc2626';
    const arrow = up ? '▲' : '▼';
    const curr = s.currency === 'USD' ? '$' : s.currency + ' ';

    return `
      <tr style="background:${bg}">
        <td style="${TD}font-weight:700;font-size:15px">${s.symbol}</td>
        <td style="${TD}">${curr}${fmt(s.price)}</td>
        <td style="${TD}color:${color};font-weight:600">${arrow} ${curr}${fmt(Math.abs(s.change))}</td>
        <td style="${TD}color:${color};font-weight:700">${arrow} ${fmt(Math.abs(s.changePercent))}%</td>
        <td style="${TD}">${fmtVolume(s.volume)}</td>
        <td style="${TD}">${curr}${fmt(s.high)}</td>
        <td style="${TD}">${curr}${fmt(s.low)}</td>
      </tr>`;
  }).join('');

  const errSection = errors.length > 0
    ? `<p style="color:#dc2626;font-size:13px;margin-top:12px">⚠️ שגיאות: ${errors.join(' | ')}</p>`
    : '';

  return `<!DOCTYPE html>
<html dir="rtl" lang="he">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,sans-serif;direction:rtl">
  <div style="max-width:680px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.08)">
    <div style="background:#0f172a;padding:20px 24px">
      <h2 style="margin:0;color:#fff;font-size:20px">${modeLabel}</h2>
      <p style="margin:4px 0 0;color:#94a3b8;font-size:13px">${now}</p>
    </div>
    <div style="padding:20px 24px">
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <thead>
          <tr style="background:#1e293b;color:#e2e8f0">
            <th style="${TH}">מניה</th>
            <th style="${TH}">מחיר</th>
            <th style="${TH}">שינוי</th>
            <th style="${TH}">שינוי %</th>
            <th style="${TH}">נפח</th>
            <th style="${TH}">גבוה</th>
            <th style="${TH}">נמוך</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      ${errSection}
    </div>
    <div style="background:#f8fafc;padding:12px 24px;border-top:1px solid #e2e8f0">
      <p style="margin:0;color:#94a3b8;font-size:11px">Stock Alert Bot · בורסת NYSE/NASDAQ · שעות מסחר 16:30–23:00 שעון ישראל</p>
    </div>
  </div>
</body>
</html>`;
}

const TH = 'padding:10px 14px;text-align:right;font-weight:600;';
const TD = 'padding:10px 14px;border-bottom:1px solid #f1f5f9;';

async function main() {
  const mode = process.argv[2] === 'close' ? 'close' : 'open';
  const config = loadConfig();

  if (!FORCE && !isTradingDay()) {
    console.log(`[${new Date().toISOString()}] Not a trading day — skipping.`);
    return;
  }

  if (!isInTimeWindow(mode)) {
    console.log(`[${new Date().toISOString()}] Outside ${mode} time window (DST guard) — skipping.`);
    return;
  }

  const stocks = [];
  const errors = [];

  for (const symbol of config.stocks) {
    try {
      const data = await fetchStockData(symbol.trim().toUpperCase());
      stocks.push(data);
    } catch (err) {
      errors.push(`${symbol}: ${err.message}`);
      console.error(`Failed to fetch ${symbol}:`, err.message);
    }
  }

  if (stocks.length === 0) {
    console.error('No data fetched. Aborting.');
    process.exitCode = 1;
    return;
  }

  const modeLabel = mode === 'open' ? 'פתיחת מסחר' : 'סיום מסחר';
  const dateStr = new Date().toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' });
  const subject = `📊 ${modeLabel} | ${dateStr}`;
  const html = buildHtml(mode, stocks, errors);

  if (DRY_RUN) {
    console.log('--- DRY RUN ---');
    console.log('Subject:', subject);
    console.log('Stocks:', stocks.map(s => `${s.symbol} $${s.price.toFixed(2)} (${s.changePercent.toFixed(2)}%)`).join(', '));
    return;
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: config.email.user,
      pass: config.email.appPassword,
    },
  });

  await transporter.sendMail({
    from: `"Stock Alert" <${config.email.user}>`,
    to: config.email.to,
    subject,
    html,
  });

  const ts = new Date().toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' });
  console.log(`[${ts}] Sent "${subject}" → ${config.email.to}`);
}

main().catch(err => {
  console.error('Fatal:', err.message);
  process.exitCode = 1;
});
