import { describe, expect, test } from 'vitest';
import { mount } from '@vue/test-utils';
import OperatorList from '../../src/ui/OperatorList.vue';
import { GLOSSARY } from '../../src/ui/glossary';

describe('operators in range', () => {
  test('the list explains that available is not the same as allowed', () => {
    const w = mount(OperatorList, { props: { operators: [{ name: 'Sunrise', plmn: '22802', technology: 'LTE', status: 'available', current: false }] } });
    expect(w.find('.label .help-q').exists()).toBe(true);
    expect(GLOSSARY['Operators in range']).toMatch(/forbidden/i);
    expect(GLOSSARY['Operators in range']).toMatch(/not.*refused/i);
    w.unmount();
  });
});
