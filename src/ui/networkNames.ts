import { shallowRef } from 'vue';

export interface Network { name: string; country: string }

// Reactive, so an overview built before the list arrived is built again once it is here.
const table = shallowRef<Map<string, Network> | undefined>();
let loading: Promise<void> | undefined;

/** Loads the network list (about 23 kB) the first time it is needed. */
export function loadNetworkNames(): Promise<void> {
  loading ??= import('../data/networkNames').then(({ COUNTRIES, NETWORKS }) => {
    const map = new Map<string, Network>();
    for (const [code, entry] of Object.entries(NETWORKS)) {
      const [name, country] = entry.split('|');
      map.set(code, { name, country: COUNTRIES[Number(country)] ?? '' });
    }
    table.value = map;
  });
  return loading;
}

/** The network behind a code (MCC and MNC, "22803"), once the list has loaded. */
export function networkOf(code: string | undefined): Network | undefined {
  return code === undefined ? undefined : table.value?.get(code);
}
