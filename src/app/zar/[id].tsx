import { useLocalSearchParams } from 'expo-router';

import { RuleEditor } from '@/features/locks/rule-editor';

/** `/zar/uj` opens a new rule; any other id edits that rule. */
export default function LockRuleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RuleEditor key={id} id={id} />;
}
