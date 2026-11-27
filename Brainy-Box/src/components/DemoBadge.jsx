import { useMeta } from '../hooks/useMeta.js';
import SourcePill from './SourcePill.jsx';

export default function DemoBadge() {
  const meta = useMeta();
  if (!meta?.sources) return null;
  // Steadfast pill only shows once the company has actually configured it —
  // otherwise every company without Steadfast would show a permanent
  // "Offline" pill for an integration they never set up.
  const steadfastConfigured =
    meta.company?.steadfastApiKeySet && meta.company?.steadfastSecretKeySet;
  return (
    <div className="flex items-center gap-1.5">
      <SourcePill source="Woo" status={meta.sources.woo} />
      <SourcePill source="Pathao" status={meta.sources.pathao} />
      {steadfastConfigured && (
        <SourcePill source="Steadfast" status={meta.sources.steadfast} />
      )}
    </div>
  );
}
