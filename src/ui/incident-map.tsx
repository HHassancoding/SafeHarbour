import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { BadgeCheck, ChevronRight, CircleAlert, MapPin, X } from 'lucide-react';
import { divIcon } from 'leaflet';
import { Circle, GeoJSON, MapContainer, Marker, Pane, ScaleControl, TileLayer } from 'react-leaflet';
import type { GeoJsonObject } from 'geojson';
import 'leaflet/dist/leaflet.css';
import boundary from '../assets/britain-basemap.json';
import type { Incident } from '../services/types';
import { Message, Modal, PageHeading } from './primitives';

type ReviewerFields = 'estHouseholds' | 'estPeople' | 'applicationCount';
export type MapIncident = Omit<Incident, ReviewerFields> & Partial<Pick<Incident, ReviewerFields>>;

interface Props {
  mode: 'reviewer' | 'applicant';
  incidents: MapIncident[];
  openingBlock: (incidentId: string) => string | null;
  onOpen: (incidentId: string, budgetPounds: number) => void;
  onClose: (incidentId: string) => void;
  navigate: (path: string) => void;
  policy: { label: string; value: string }[];
}

const severity = {
  1: { label: 'Severe Flood Warning', tone: 'severe', colour: '#a12b37' },
  2: { label: 'Flood Warning', tone: 'warning', colour: '#b84b20' },
  3: { label: 'Flood Alert', tone: 'alert', colour: '#866009' },
};

const areaLabels = [
  { lat: 53.2, long: -2.45, text: 'ENGLAND' },
  { lat: 55.9, long: -4.0, text: 'SCOTLAND' },
  { lat: 52.02, long: -3.8, text: 'WALES' },
  { lat: 53.37, long: -7.5, text: 'IRELAND' },
  { lat: 54.48, long: 1.18, text: 'North Sea', water: true },
  { lat: 50.17, long: -1.4, text: 'English Channel', water: true, mobileHidden: true },
];

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
const place = (record: MapIncident) => record.name.includes(record.postcodePrefix) ? record.name : `${record.name} (${record.postcodePrefix})`;
const status = { OPEN: 'Relief open', NOT_OPEN: 'Relief not open', CLOSED: 'Applications closed' };

function ReliefMap({ records, current, applicant, onSelect }: { records: MapIncident[]; current: string | null; applicant: boolean; onSelect: (id: string) => void }) {
  const [tilesShowing, setTilesShowing] = useState(false);
  const tileUrl = import.meta.env.VITE_OSM_TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  return <div className="sf-map-frame" aria-label="Map of England flood incidents" role="region" data-visual>
    <MapContainer center={[52.9, -1.5]} zoom={6} minZoom={5} maxZoom={10} maxBounds={[[46, -16], [62, 10]]} maxBoundsViscosity={0.85} scrollWheelZoom={false} keyboard={true}>
      <Pane name="sf-fallback" style={{ zIndex: 185, pointerEvents: 'none' }}>
        <GeoJSON data={boundary as GeoJsonObject} interactive={false} attribution={'Made with <a href="https://www.naturalearthdata.com/">Natural Earth</a>'} style={{ color: '#96b5a8', weight: 1, fillColor: '#edf1dc', fillOpacity: 1 }} />
      </Pane>
      {tileUrl !== 'off' && <TileLayer url={tileUrl} attribution={'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'} referrerPolicy="strict-origin-when-cross-origin" eventHandlers={{ tileload: () => setTilesShowing(true) }} />}
      {!tilesShowing && <Pane name="sf-fallback-labels" style={{ zIndex: 390, pointerEvents: 'none' }}>
        {areaLabels.map(({ lat, long, water, mobileHidden, text }) => <Marker key={text} position={[lat, long]} interactive={false} keyboard={false} icon={divIcon({ className: `sf-map-label${water ? ' sf-map-label-water' : ''}${mobileHidden ? ' sf-map-label-mobile-hidden' : ''}`, html: text, iconSize: [130, 18], iconAnchor: [65, 9] })} />)}
      </Pane>}
      <ScaleControl position="bottomright" imperial={false} />
      {records.map((record) => {
        const open = record.reliefStatus === 'OPEN';
        const muted = applicant && !open;
        const colour = muted ? '#65766d' : severity[record.severityLevel].colour;
        const markerClass = [`sf-pin`, `sf-level-${record.severityLevel}`, open && 'sf-pin-open', muted && 'sf-pin-unavailable'].filter(Boolean).join(' ');
        const label = `${place(record)}. ${record.severityLabel}. ${status[record.reliefStatus]}.`;
        const marker = divIcon({ className: `sf-pin-icon${current === record.id ? ' sf-pin-selected' : ''}`, html: `<span class="${markerClass}" aria-hidden="true"><span>!</span></span>`, iconSize: [33, 33], iconAnchor: [16, 30] });
        return <Fragment key={record.id}>
          <Circle center={[record.lat, record.long]} radius={record.radiusMeters} interactive={false} pathOptions={{ color: colour, fillColor: colour, opacity: .58, weight: current === record.id ? 2.5 : 1.5, fillOpacity: .18 }} />
          <Marker position={[record.lat, record.long]} title={label} alt={label} icon={marker} autoPanOnFocus={false} zIndexOffset={current === record.id ? 200 : 0} eventHandlers={{ click: () => onSelect(record.id) }} />
        </Fragment>;
      })}
    </MapContainer>
    <div className="sf-map-legend" aria-label="Map legend">
      {([1, 2, 3] as const).map((level) => <span key={level}><i className={`sf-level-marker sf-level-${level}`} />{severity[level].label}</span>)}
      <span><i className="sf-open-marker" />Relief open</span>
    </div>
  </div>;
}

export function IncidentMap({ mode, incidents, openingBlock, onOpen, onClose, navigate, policy }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'open' | 'close' | null>(null);
  const [error, setError] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const detail = useRef<HTMLDivElement>(null);
  const revealOnSelection = useRef(false);
  const selected = incidents.find((record) => record.id === selectedId);
  const applicant = mode === 'applicant';
  const openCount = incidents.filter((record) => record.reliefStatus === 'OPEN').length;
  const blocked = selected && !applicant ? openingBlock(selected.id) : null;

  function revealDetail() {
    if (matchMedia('(max-width: 690px)').matches) detail.current?.scrollIntoView({ block: 'nearest' });
  }

  useEffect(() => {
    if (selectedId && revealOnSelection.current) {
      revealOnSelection.current = false;
      revealDetail();
    }
  }, [selectedId]);

  function select(id: string, fromMarker = false) {
    if (fromMarker && selectedId === id) revealDetail();
    revealOnSelection.current = fromMarker && selectedId !== id;
    setSelectedId(id);
    setError('');
    setAnnouncement('');
  }

  function closeResponse() {
    if (!selected) return;
    try { onClose(selected.id); setDialog(null); setError(''); setAnnouncement(`Applications closed for ${place(selected)}.`); }
    catch (error) { setError(error instanceof Error ? error.message : 'The response could not be closed.'); }
  }

  return <section className="sf-map-workspace" data-enter>
    <PageHeading title="Flood response map">
      {applicant ? 'Choose a flood area where support is open.' : 'Review flood warnings in England and open relief where households can apply.'}
    </PageHeading>
    <div className="sf-sr-only" role="status">{announcement}</div>
    <div className="sf-map-layout">
      <ReliefMap records={incidents} current={selectedId} applicant={applicant} onSelect={(id) => select(id, true)} />
      <aside className="sf-panel sf-incident-rail" aria-labelledby="sf-incident-list-title">
        <div className="sf-incident-rail-heading"><h2 id="sf-incident-list-title">Flood incidents</h2>{openCount > 0 && <span className="sf-meta">{openCount} open</span>}</div>
        <ul className="sf-incident-list">
          {incidents.map((record) => <li key={record.id}>
            <button className="sf-incident-option" type="button" aria-expanded={selectedId === record.id} aria-controls={selectedId === record.id ? 'sf-incident-details' : undefined} onClick={() => select(record.id)}>
              <i className={`sf-level-marker sf-level-${record.severityLevel}${applicant && record.reliefStatus !== 'OPEN' ? ' sf-pin-unavailable' : ''}`} aria-hidden="true" />
              <span><span className="sf-incident-option-name">{place(record)}</span><span className="sf-incident-option-state">{record.severityLabel}{record.reliefStatus !== 'OPEN' && ` · ${status[record.reliefStatus]}`}</span></span>
              {record.reliefStatus === 'OPEN' ? <span className="sf-badge sf-badge-open">Relief open</span> : <ChevronRight size={18} aria-hidden="true" />}
            </button>
          </li>)}
        </ul>
        {selected && <div ref={detail} id="sf-incident-details" className="sf-incident-detail" key={selected.id} aria-labelledby="sf-incident-detail-title">
          <div className="sf-detail-title"><div><h3 id="sf-incident-detail-title">{place(selected)}</h3><p className="sf-meta sf-detail-meta">{selected.riverOrSource} · Updated {dateFormat.format(new Date(selected.lastUpdated))}</p></div><button className="sf-icon-button" type="button" aria-label="Close incident details" onClick={() => setSelectedId(null)}><X size={18} aria-hidden="true" /></button></div>
          <span className={`sf-badge sf-badge-${severity[selected.severityLevel].tone}`}><CircleAlert size={14} aria-hidden="true" />{selected.severityLabel}</span>
          <p>{selected.message}</p>
          {!applicant && <dl className="sf-detail-summary">
            <div><dt>Estimated affected (demo estimate)</dt><dd>~{selected.estHouseholds} households · ~{selected.estPeople} people</dd></div>
            <div><dt>Applications so far</dt><dd>{selected.applicationCount ?? 0}</dd></div>
            <div><dt>Response</dt><dd>{status[selected.reliefStatus]}</dd></div>
          </dl>}
          {applicant && selected.reliefStatus === 'OPEN' && <button className="sf-button sf-primary" type="button" onClick={() => navigate(`/apply/${selected.id}`)}>Apply for support</button>}
          {applicant && selected.reliefStatus !== 'OPEN' && <Message>{selected.reliefStatus === 'CLOSED' ? 'Applications have closed for this area.' : 'Support is not open for this area yet.'}</Message>}
          {!applicant && selected.reliefStatus === 'NOT_OPEN' && <>
            <button className="sf-button sf-primary" type="button" disabled={Boolean(blocked)} aria-describedby={blocked ? 'sf-incident-opening-reason' : undefined} onClick={() => setDialog('open')}>Open relief response for this area</button>
            {blocked && <p className="sf-meta" id="sf-incident-opening-reason">{blocked}</p>}
          </>}
          {!applicant && selected.reliefStatus !== 'NOT_OPEN' && <div className="sf-actions">
            <button className="sf-button sf-primary" type="button" onClick={() => navigate(`/dashboard/${selected.id}`)}>View dashboard</button>
            {selected.reliefStatus === 'OPEN' && <button className="sf-button sf-secondary" type="button" onClick={() => { setError(''); setDialog('close'); }}>Close applications</button>}
          </div>}
        </div>}
      </aside>
    </div>
    <p className="sf-map-source"><MapPin size={14} aria-hidden="true" /> Fictional incidents in England. Warning levels follow Environment Agency terminology.</p>
    {dialog === 'open' && selected && <OpenResponse key={selected.id} record={selected} policy={policy} onOpen={(pounds) => { onOpen(selected.id, pounds); setDialog(null); setAnnouncement(`Relief is open for ${place(selected)}.`); }} onCancel={() => setDialog(null)} />}
    {dialog === 'close' && selected && <Modal title="Close applications?" onClose={() => setDialog(null)}>
      <div className="sf-dialog-body"><p>New applications for {place(selected)} will close. Submitted applications can still be reviewed and paid.</p>{error && <Message tone="error">{error}</Message>}</div>
      <div className="sf-actions sf-dialog-actions"><button className="sf-button sf-secondary" type="button" onClick={() => setDialog(null)}>Cancel</button><button className="sf-button sf-primary" type="button" onClick={closeResponse}>Close applications</button></div>
    </Modal>}
  </section>;
}

function OpenResponse({ record, policy, onOpen, onCancel }: { record: MapIncident; policy: Props['policy']; onOpen: (budget: number) => void; onCancel: () => void }) {
  const [confirmed, setConfirmed] = useState(false);
  const [budget, setBudget] = useState('10000');
  const [error, setError] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed) return;
    try { onOpen(Number(budget)); }
    catch (error) { setError(error instanceof Error ? error.message : 'The response could not be opened.'); }
  }

  return <Modal title="Open relief response" onClose={onCancel}>
    <form onSubmit={submit}>
      <div className="sf-dialog-body">
        <p>{place(record)} · {record.severityLabel}</p>
        <label className="sf-field">Programme budget (£)<input type="number" min={1000} max={100000} step={1} required value={budget} onChange={(event) => setBudget(event.target.value)} /></label>
        <section><h3>Fictional grant policy</h3><dl className="sf-policy">{policy.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>
        <label className="sf-check"><input type="checkbox" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />I confirm this response is approved to open.</label>
        {error && <Message tone="error">{error}</Message>}
      </div>
      <div className="sf-actions sf-dialog-actions"><button className="sf-button sf-secondary" type="button" onClick={onCancel}>Cancel</button><button className="sf-button sf-primary" type="submit" disabled={!confirmed}><BadgeCheck size={18} aria-hidden="true" />Open response</button></div>
    </form>
  </Modal>;
}
