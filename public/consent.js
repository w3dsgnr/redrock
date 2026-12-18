// Retire the old review preference without reading it or enabling metrics.
try { localStorage.removeItem('redrock:review:metrics'); } catch { /* Storage may be blocked. */ }
