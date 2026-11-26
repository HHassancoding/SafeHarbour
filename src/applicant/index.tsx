import { getDraft, getIncident } from '../services';
import { Message, PageHeading } from '../ui/primitives';
import { ApplicationWizard } from './wizard';
import { ApplicationTracker } from './tracking';
import './applicant.css';

type Navigate = (path: string) => void;

export function ApplicantWorkspace({ page, actorId, incidentId, navigate }: { page: 'apply' | 'track'; actorId: string; incidentId?: string; navigate: Navigate }) {
  if (page === 'track') return <ApplicationTracker actorId={actorId} navigate={navigate} />;

  try {
    if (!incidentId) throw new Error('Choose a flood area before you apply.');
    const incident = getIncident(incidentId);
    if (incident.reliefStatus !== 'OPEN') throw new Error('Support is not open for this area.');
    return <ApplicationWizard key={incidentId} actorId={actorId} incident={incident} initialDraft={getDraft(incidentId, actorId)} navigate={navigate} />;
  } catch (error) {
    return <div className="sf-applicant">
      <PageHeading title="Apply for support" />
      <div className="sf-panel sf-app-stack">
        <Message tone="error">{error instanceof Error ? error.message : 'The application could not be opened.'}</Message>
        <button className="sf-button sf-secondary" type="button" onClick={() => navigate('/')}>Back to flood map</button>
      </div>
    </div>;
  }
}
