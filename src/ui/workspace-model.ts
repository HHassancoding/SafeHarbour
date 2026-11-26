import {
  actors, budgetPenceFromPounds, canOpenResponse, closeApplications, formatGBP, getIncident, GRANT_POLICY, INELIGIBLE_INCIDENT_MESSAGE, listIncidents,
  openReliefResponse, resetDemoData,
} from '../services';
import type { MapIncident } from './incident-map';

const actorIds = { reviewer: 'reviewer-01', applicant: 'applicant-01', field: 'field-officer-01' } as const;
type ActorId = typeof actorIds[keyof typeof actorIds];

export const workspace = {
  actorId: (role: keyof typeof actorIds) => actorIds[role],
  roleName: (role: keyof typeof actorIds) => actors.find(({ id }) => id === actorIds[role])?.name ?? role,
  incidents(actorId: ActorId): MapIncident[] {
    return listIncidents().map((incident) => {
      if (actorId !== 'applicant-01') return incident;
      const { estHouseholds: _households, estPeople: _people, applicationCount: _applications, ...publicIncident } = incident;
      return publicIncident;
    });
  },
  openingBlock: (id: string) => canOpenResponse(getIncident(id)) ? null : INELIGIBLE_INCIDENT_MESSAGE,
  open: (id: string, budgetPounds: number, actorId: ActorId) => openReliefResponse(id, actorId, budgetPenceFromPounds(budgetPounds), true),
  close: (id: string, actorId: ActorId) => closeApplications(id, actorId),
  reset: resetDemoData,
  policy: [
    { label: 'Base household support', value: formatGBP(GRANT_POLICY.basePence) },
    { label: 'Each dependent child', value: formatGBP(GRANT_POLICY.perChildPence) },
    { label: 'Verified temporary displacement', value: formatGBP(GRANT_POLICY.displacementPence) },
    { label: 'Maximum per household', value: formatGBP(GRANT_POLICY.capPence) },
  ],
};
