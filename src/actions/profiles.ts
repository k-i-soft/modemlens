import { ASR_ACTIONS, ASR_PROFILE_ID } from './asr';
import { ACTIONS, EC200A_PROFILE_ID } from './ec200a';
import { EC25_ACTIONS, EC25_PROFILE_ID } from './ec25';
import { RM520N_ACTIONS, RM520N_PROFILE_ID } from './rm520n';
import { SIM7000_ACTIONS, SIM7000_PROFILE_ID } from './sim7000';
import type { ActionDefinition } from './types';

/** The actions a modem profile offers. Empty for every profile without its own definitions. */
export function actionsFor(profileId: string | undefined): ActionDefinition[] {
  if (profileId === EC200A_PROFILE_ID) return ACTIONS;
  if (profileId === ASR_PROFILE_ID) return ASR_ACTIONS;
  if (profileId === SIM7000_PROFILE_ID) return SIM7000_ACTIONS;
  if (profileId === RM520N_PROFILE_ID) return RM520N_ACTIONS;
  if (profileId === EC25_PROFILE_ID) return EC25_ACTIONS;
  return [];
}
