import {
  budgetPenceFromPounds, canOpenResponse, closeApplications, formatGBP, getIncident, GRANT_POLICY, INELIGIBLE_INCIDENT_MESSAGE, listIncidents,
  openReliefResponse, resetDemoData,
} from '../services';
import type { MapIncident } from './incident-map';

export const workspace = {
  incidents(isApplicant: boolean): MapIncident[] {
    return listIncidents().map((incident) => {
      if (!isApplicant) return incident;
      const { estHouseholds: _households, estPeople: _people, applicationCount: _applications, ...publicIncident } = incident;
      return publicIncident;
    });
  },
  openingBlock: (id: string) => canOpenResponse(getIncident(id)) ? null : INELIGIBLE_INCIDENT_MESSAGE,
  open: (id: string, budgetPounds: number, actorId: string) => openReliefResponse(id, actorId, budgetPenceFromPounds(budgetPounds), true),
  close: (id: string, actorId: string) => closeApplications(id, actorId),
  reset: resetDemoData,
  policy: [
    { label: 'Base household support', value: formatGBP(GRANT_POLICY.basePence) },
    { label: 'Each dependent child', value: formatGBP(GRANT_POLICY.perChildPence) },
    { label: 'Verified temporary displacement', value: formatGBP(GRANT_POLICY.displacementPence) },
    { label: 'Maximum per household', value: formatGBP(GRANT_POLICY.capPence) },
  ],
};
