import { lazy, Suspense, useCallback, useEffect } from 'react';
import { Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { DeviceDrawer } from './components/DeviceDrawer';
import { Shell } from './components/Shell';
import { useStore } from './state/store';
import { Overview } from './views/Overview';

const Fleet = lazy(() => import('./views/Fleet'));
const Rules = lazy(() => import('./views/Rules'));
const Exceptions = lazy(() => import('./views/Exceptions'));
const Trend = lazy(() => import('./views/Trend'));
const Tickets = lazy(() => import('./views/Tickets'));
const ImportView = lazy(() => import('./views/Import'));
const Baseline = lazy(() => import('./views/Baseline'));
const Report = lazy(() => import('./views/Report'));
const NotFound = lazy(() => import('./views/NotFound'));

const TITLES: Record<string, string> = {
  '/': 'Overview',
  '/fleet': 'Fleet',
  '/rules': 'Rule failures',
  '/exceptions': 'Exceptions',
  '/trend': 'Trend & drift',
  '/tickets': 'Tickets',
  '/import': 'Import CSV',
  '/baseline': 'Baseline',
  '/report': 'Compliance report',
};

function DrawerHost() {
  const [params, setParams] = useSearchParams();
  const id = params.get('device');
  const close = useCallback(() => {
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete('device');
        return next;
      },
      { replace: true },
    );
  }, [setParams]);
  if (!id) return null;
  return <DeviceDrawer deviceId={id} onClose={close} />;
}

export function App() {
  const store = useStore();
  const { pathname } = useLocation();

  useEffect(() => {
    const key = '/' + (pathname.split('/')[1] ?? '');
    document.title = `${TITLES[key] ?? 'Not found'} · Fleet Posture`;
  }, [pathname]);

  if (store.status === 'loading') {
    return (
      <div className="loading" role="status">
        CALIBRATING FLEET DATA
      </div>
    );
  }
  if (store.status === 'error') {
    return (
      <div className="loading" role="alert">
        Could not start: {store.error}
      </div>
    );
  }

  return (
    <Shell>
      <Suspense fallback={<div className="loading">LOADING</div>}>
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/fleet" element={<Fleet />} />
          <Route path="/rules" element={<Rules />} />
          <Route path="/rules/:ruleId" element={<Rules />} />
          <Route path="/exceptions" element={<Exceptions />} />
          <Route path="/trend" element={<Trend />} />
          <Route path="/tickets" element={<Tickets />} />
          <Route path="/import" element={<ImportView />} />
          <Route path="/baseline" element={<Baseline />} />
          <Route path="/report" element={<Report />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      <DrawerHost />
    </Shell>
  );
}
