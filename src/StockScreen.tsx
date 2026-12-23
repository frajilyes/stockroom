import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  readStock,
  sellOnePiece,
  type Session,
  type StockChange,
  type StockGrid,
} from './api.ts';
import { useStockFeed } from './live.ts';

const DEFAULT_STYLE = 'DRS-1001';

function cellKey(skuId: string, siteCode: string) {
  return `${skuId}|${siteCode}`;
}

function describe(caught: unknown) {
  return caught instanceof ApiError ? `${caught.status}: ${caught.message}` : 'The API is unreachable';
}

function applyChange(grid: StockGrid, change: StockChange): StockGrid {
  if (change.styleId !== grid.style.id) return grid;

  return {
    ...grid,
    rows: grid.rows.map((row) => {
      if (row.skuId !== change.skuId) return row;
      const held = row.bySite[change.siteCode]?.held ?? 0;
      const bySite = {
        ...row.bySite,
        [change.siteCode]: {
          onHand: change.onHand,
          held,
          available: change.onHand - held,
        },
      };
      return {
        ...row,
        bySite,
        total: Object.values(bySite).reduce((n, c) => n + c.onHand, 0),
      };
    }),
  };
}

export function StockScreen({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const [styleCode, setStyleCode] = useState(DEFAULT_STYLE);
  const [grid, setGrid] = useState<StockGrid | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [flashed, setFlashed] = useState<Record<string, number>>({});

  useEffect(() => {
    let live = true;
    readStock(session.token, DEFAULT_STYLE)
      .then((first) => {
        if (live) setGrid(first);
      })
      .catch((caught: unknown) => {
        if (live) setError(describe(caught));
      });
    return () => {
      live = false;
    };
  }, [session.token]);

  const load = useCallback(
    async (code: string) => {
      setLoading(true);
      setError(null);
      try {
        setGrid(await readStock(session.token, code.trim()));
      } catch (caught) {
        setGrid(null);
        setError(describe(caught));
      } finally {
        setLoading(false);
      }
    },
    [session.token],
  );

  const apply = useCallback((change: StockChange) => {
    setGrid((current) => (current ? applyChange(current, change) : current));

    const key = cellKey(change.skuId, change.siteCode);
    setFlashed((f) => ({ ...f, [key]: Date.now() }));
    window.setTimeout(() => {
      setFlashed((f) => {
        const next = { ...f };
        delete next[key];
        return next;
      });
    }, 1600);
  }, []);

  const feed = useStockFeed(session.token, apply);

  const sell = async (skuId: string, siteId: string) => {
    setError(null);
    try {
      await sellOnePiece(session.token, { skuId, siteId });
    } catch (caught) {
      setError(describe(caught));
    }
  };

  const total = grid ? grid.rows.reduce((n, row) => n + row.total, 0) : 0;

  return (
    <main className="screen">
      <header className="bar">
        <div>
          <h1>Stock on hand</h1>
          <p className="who">
            {session.fullName} · {session.role} · {session.company}
          </p>
        </div>
        <div className="bar-right">
          <span className={feed.connected ? 'live on' : 'live off'}>
            {feed.connected ? 'live' : (feed.error ?? 'offline')}
          </span>
          <button type="button" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </header>

      <form
        className="finder"
        onSubmit={(event) => {
          event.preventDefault();
          void load(styleCode);
        }}
      >
        <label htmlFor="style">Style code</label>
        <input
          id="style"
          value={styleCode}
          onChange={(event) => setStyleCode(event.target.value)}
          spellCheck={false}
        />
        <button type="submit" disabled={loading}>
          {loading ? 'Reading' : 'Read'}
        </button>
      </form>

      {error && <p className="error">{error}</p>}

      {grid && (
        <>
          <p className="style-name">
            {grid.style.code} — {grid.style.name} · <strong>{total}</strong> pieces on hand
          </p>

          <div className="grid-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th>Colour</th>
                  <th>Size</th>
                  {grid.sites.map((site) => (
                    <th key={site.id}>{site.code}</th>
                  ))}
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {grid.rows.map((row) => (
                  <tr key={row.skuId}>
                    <td>{row.colorName}</td>
                    <td>{row.sizeCode}</td>
                    {grid.sites.map((site) => {
                      const cell = row.bySite[site.code];
                      const key = cellKey(row.skuId, site.code);
                      const mine = session.siteIds.includes(site.id);
                      return (
                        <td key={site.id} className={flashed[key] ? 'cell flash' : 'cell'}>
                          <span className="figure">{cell ? cell.onHand : 0}</span>
                          {mine && cell && cell.onHand > 0 && (
                            <button
                              type="button"
                              className="sell"
                              title={`Sell one piece of ${row.skuCode} at ${site.code}`}
                              onClick={() => void sell(row.skuId, site.id)}
                            >
                              −1
                            </button>
                          )}
                        </td>
                      );
                    })}
                    <td className="total">{row.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <footer className="feed">
            <span>{feed.received} live update(s) received</span>
            {feed.last && (
              <span>
                last: {feed.last.skuCode} at {feed.last.siteCode} → {feed.last.onHand} (
                {feed.last.source})
              </span>
            )}
            {feed.socketId && <span className="socket">socket {feed.socketId}</span>}
          </footer>
        </>
      )}
    </main>
  );
}
