import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Pressable, Text, TextInput } from './AppText';
import { adminApi } from '../lib/adminApi';

const COLORS = {
  ink: '#12273A',
  muted: '#63798A',
  green: '#0B786F',
  lime: '#D9F5EA',
  paper: '#F1F6F5',
  line: '#DCE8E5',
  white: '#FFFFFF',
  red: '#C34242',
};

type PaymentMethod = {
  id: string;
  name: string;
  payment_instructions: string;
  is_active: boolean;
  is_cash: boolean;
};

function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === 'object'
    && value !== null
    && typeof (value as Record<string, unknown>).id === 'string'
    && typeof (value as Record<string, unknown>).name === 'string'
    && typeof (value as Record<string, unknown>).payment_instructions === 'string'
    && typeof (value as Record<string, unknown>).is_active === 'boolean'
    && typeof (value as Record<string, unknown>).is_cash === 'boolean';
}

export default function AdminPaymentMethodsConsole({ onClose }: { onClose: () => void }) {
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [name, setName] = useState('');
  const [paymentInstructions, setPaymentInstructions] = useState('');
  const [instructionDrafts, setInstructionDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadMethods = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result: unknown = await adminApi<unknown>('/api/admin/payment-methods');
      if (typeof result !== 'object' || result === null
        || !Array.isArray((result as Record<string, unknown>).payment_methods)
        || !(result as { payment_methods: unknown[] }).payment_methods.every(isPaymentMethod)) {
        throw new Error('The server returned incomplete payment method details. Confirm the VPS API is updated, then refresh.');
      }
      const loadedMethods = (result as { payment_methods: PaymentMethod[] }).payment_methods;
      setMethods(loadedMethods);
      setInstructionDrafts(Object.fromEntries(
        loadedMethods.map((method) => [method.id, method.payment_instructions]),
      ));
      return true;
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load payment methods.');
      setNotice('');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadMethods);
  }, [loadMethods]);

  const addMethod = async () => {
    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 40) {
      setError('Enter a payment method name between 2 and 40 characters.');
      return;
    }
    const instructions = paymentInstructions.trim();
    if (instructions.length < 3 || instructions.length > 500) {
      setError('Enter payment details between 3 and 500 characters.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result: unknown = await adminApi<unknown>('/api/admin/payment-methods', {
        method: 'POST',
        body: JSON.stringify({ name: trimmedName, payment_instructions: instructions }),
      });
      if (typeof result !== 'object' || result === null
        || !('payment_method' in result)
        || !isPaymentMethod(result.payment_method)) {
        throw new Error('The server did not confirm the new payment method. Refresh and verify before continuing.');
      }
      const savedMethod = result.payment_method;
      setMethods((current) => [...current, savedMethod]);
      setInstructionDrafts((current) => ({
        ...current,
        [savedMethod.id]: savedMethod.payment_instructions,
      }));
      setName('');
      setPaymentInstructions('');
      setNotice('Payment method added with driver-visible details and wallet top-up instructions.');
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not add this payment method.');
    } finally {
      setSaving(false);
    }
  };

  const saveInstructions = async (method: PaymentMethod) => {
    const instructions = (instructionDrafts[method.id] ?? '').trim();
    if (instructions.length > 500) {
      setError('Payment instructions must be 500 characters or fewer.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result: unknown = await adminApi<unknown>(`/api/admin/payment-methods/${method.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ payment_instructions: instructions }),
      });
      if (typeof result !== 'object' || result === null
        || !('payment_method' in result)
        || !isPaymentMethod(result.payment_method)) {
        throw new Error('The server did not confirm the saved payment details. Refresh and verify before continuing.');
      }
      const savedMethod = result.payment_method;
      setMethods((current) => current.map((item) => item.id === savedMethod.id ? savedMethod : item));
      setInstructionDrafts((current) => ({
        ...current,
        [savedMethod.id]: savedMethod.payment_instructions,
      }));
      setNotice(`Payment instructions saved for ${method.name}.`);
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save payment instructions.');
    } finally {
      setSaving(false);
    }
  };

  const setMethodActive = async (method: PaymentMethod) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await adminApi(`/api/admin/payment-methods/${method.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !method.is_active }),
      });
      setNotice(method.is_active
        ? 'Payment method hidden from driver choices.'
        : 'Payment method made available to drivers.');
      await loadMethods();
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not update this payment method.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <View style={styles.content}>
        <View style={styles.topBar}>
          <View style={styles.heading}>
            <View style={styles.iconBox}>
              <Ionicons name="card-outline" size={20} color={COLORS.lime} />
            </View>
            <View style={styles.headingCopy}>
              <Text style={styles.eyebrow}>DRIVER SETTINGS</Text>
              <Text style={styles.title}>Payment methods</Text>
            </View>
          </View>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.closeButton}>
            <Ionicons name="arrow-back-outline" size={15} color={COLORS.green} />
            <Text style={styles.closeText}>Back to admin</Text>
          </Pressable>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Add a payment option</Text>
          <Text style={styles.copy}>
            Drivers see these details under each payment method. The same details are used for wallet top-ups, which are credited only after admin approval.
          </Text>
          <View style={styles.addRow}>
            <TextInput
              accessibilityLabel="New payment method name"
              maxLength={40}
              onChangeText={setName}
              placeholder="For example, Easypaisa"
              returnKeyType="done"
              style={styles.input}
              value={name}
            />
            <Pressable
              accessibilityRole="button"
              disabled={saving || name.trim().length < 2 || paymentInstructions.trim().length < 3}
              onPress={() => void addMethod()}
              style={[
                styles.addButton,
                (saving || name.trim().length < 2 || paymentInstructions.trim().length < 3) && styles.disabled,
              ]}
            >
              {saving ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.addText}>Add</Text>}
            </Pressable>
          </View>
          <Text style={styles.fieldLabel}>PAYMENT DETAILS (SHOWN TO DRIVERS)</Text>
          <TextInput
            accessibilityLabel="Payment details shown to drivers and used for wallet top-ups"
            maxLength={500}
            multiline
            onChangeText={setPaymentInstructions}
            placeholder={'Account name: ...\nAccount number / phone / IBAN: ...\nInstructions: ...'}
            style={styles.instructionsInput}
            value={paymentInstructions}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {notice ? <Text style={styles.notice}>{notice}</Text> : null}
        </View>

        <View style={styles.card}>
          <View style={styles.listHeading}>
            <Text style={styles.cardTitle}>Available options</Text>
            <Pressable accessibilityRole="button" onPress={() => void loadMethods()}>
              <Text style={styles.refreshText}>Refresh</Text>
            </Pressable>
          </View>
          {loading ? <ActivityIndicator color={COLORS.green} /> : null}
          {!loading && methods.length === 0 ? (
            <Text style={styles.copy}>No payment methods are configured.</Text>
          ) : null}
          {methods.map((method) => (
            <View key={method.id} style={styles.methodItem}>
              <View style={styles.methodRow}>
                <View style={styles.methodCopy}>
                  <Text style={styles.methodName}>{method.name}</Text>
                  <Text style={styles.methodStatus}>
                    {method.is_cash ? 'Always available' : method.is_active ? 'Available to drivers' : 'Hidden from drivers'}
                  </Text>
                </View>
                {method.is_cash ? (
                  <View style={styles.alwaysBadge}>
                    <Text style={styles.alwaysText}>Required</Text>
                  </View>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${method.is_active ? 'Disable' : 'Enable'} ${method.name}`}
                    disabled={saving}
                    onPress={() => void setMethodActive(method)}
                    style={[styles.toggle, method.is_active ? styles.toggleActive : styles.toggleInactive]}
                  >
                    <Text style={[styles.toggleText, method.is_active && styles.toggleTextActive]}>
                      {method.is_active ? 'Enabled' : 'Disabled'}
                    </Text>
                  </Pressable>
                )}
              </View>
              {!method.is_cash ? (
                <>
                  <Text style={styles.methodStatus}>Shown to drivers and used for wallet top-ups</Text>
                  <TextInput
                    accessibilityLabel={`${method.name} payment details for drivers and wallet top-ups`}
                    maxLength={500}
                    multiline
                    onChangeText={(text) => setInstructionDrafts((drafts) => ({
                      ...drafts,
                      [method.id]: text,
                    }))}
                    placeholder={'Account name: ...\nAccount number / phone / IBAN: ...\nInstructions: ...'}
                    style={styles.instructionsInput}
                    value={instructionDrafts[method.id] ?? ''}
                  />
                  <Pressable
                    accessibilityRole="button"
                    disabled={saving}
                    onPress={() => void saveInstructions(method)}
                    style={[styles.saveInstructionsButton, saving && styles.disabled]}
                  >
                    <Text style={styles.saveInstructionsText}>Save instructions</Text>
                  </Pressable>
                </>
              ) : null}
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, padding: 18, paddingTop: 22, paddingBottom: 40, backgroundColor: COLORS.paper },
  content: { width: '100%', maxWidth: 900, alignSelf: 'center', gap: 14 },
  topBar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, marginBottom: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  iconBox: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.green },
  headingCopy: { gap: 3 },
  eyebrow: { color: COLORS.green, fontSize: 9, fontWeight: '900', letterSpacing: 1.3 },
  title: { color: COLORS.ink, fontSize: 21, fontWeight: '900' },
  closeButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 10, backgroundColor: COLORS.white },
  closeText: { color: COLORS.green, fontSize: 10, fontWeight: '800' },
  card: { padding: 16, borderWidth: 1, borderColor: COLORS.line, borderRadius: 16, backgroundColor: COLORS.white, gap: 12 },
  cardTitle: { color: COLORS.ink, fontSize: 15, fontWeight: '900' },
  copy: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
  fieldLabel: { color: COLORS.muted, fontSize: 9, fontWeight: '900', letterSpacing: 0.7 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { minHeight: 44, flex: 1, paddingHorizontal: 11, borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, color: COLORS.ink, fontSize: 12 },
  instructionsInput: { minHeight: 62, paddingHorizontal: 11, paddingVertical: 9, borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, color: COLORS.ink, fontSize: 11, textAlignVertical: 'top' },
  addButton: { minHeight: 44, minWidth: 72, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, backgroundColor: COLORS.green },
  addText: { color: COLORS.white, fontSize: 11, fontWeight: '900' },
  disabled: { opacity: 0.55 },
  error: { color: COLORS.red, fontSize: 11, lineHeight: 16 },
  notice: { color: COLORS.green, fontSize: 11, lineHeight: 16 },
  listHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  refreshText: { color: COLORS.green, fontSize: 11, fontWeight: '800' },
  methodRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  methodItem: { gap: 8, paddingVertical: 7, borderTopWidth: 1, borderTopColor: COLORS.line },
  methodCopy: { flex: 1, gap: 3 },
  methodName: { color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  methodStatus: { color: COLORS.muted, fontSize: 10 },
  alwaysBadge: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 20, backgroundColor: COLORS.lime },
  alwaysText: { color: COLORS.green, fontSize: 9, fontWeight: '900' },
  toggle: { minWidth: 78, alignItems: 'center', paddingHorizontal: 9, paddingVertical: 7, borderRadius: 20 },
  toggleActive: { backgroundColor: COLORS.lime },
  toggleInactive: { backgroundColor: COLORS.paper },
  toggleText: { color: COLORS.muted, fontSize: 9, fontWeight: '800' },
  toggleTextActive: { color: COLORS.green },
  saveInstructionsButton: { alignSelf: 'flex-start', paddingHorizontal: 11, paddingVertical: 8, borderRadius: 8, backgroundColor: COLORS.lime },
  saveInstructionsText: { color: COLORS.green, fontSize: 10, fontWeight: '900' },
});
