import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Pressable, Text } from './AppText';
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
  orange: '#A55B08',
};

type TopUpRequest = {
  id: string;
  user_id: string;
  display_name: string;
  email: string;
  amount_pkr: number;
  transaction_reference: string | null;
  receipt_url: string | null;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  payment_method: string;
};

const PAGE_SIZE = 50;

function isTopUpRequest(value: unknown): value is TopUpRequest {
  if (typeof value !== 'object' || value === null) return false;
  const request = value as Record<string, unknown>;
  return typeof request.id === 'string'
    && typeof request.user_id === 'string'
    && typeof request.display_name === 'string'
    && typeof request.email === 'string'
    && typeof request.amount_pkr === 'number'
    && Number.isSafeInteger(request.amount_pkr)
    && (typeof request.transaction_reference === 'string' || request.transaction_reference === null)
    && (typeof request.receipt_url === 'string' || request.receipt_url === null)
    && ['pending', 'approved', 'rejected'].includes(String(request.status))
    && typeof request.created_at === 'string'
    && (typeof request.reviewed_at === 'string' || request.reviewed_at === null)
    && (typeof request.reviewed_by === 'string' || request.reviewed_by === null)
    && typeof request.payment_method === 'string';
}

function formatPkr(amount: number) {
  return `PKR ${amount.toLocaleString()}`;
}

function formatDate(value: string) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString() : 'Time unavailable';
}

export default function AdminWalletTopUpsConsole({ onClose }: { onClose: () => void }) {
  const [requests, setRequests] = useState<TopUpRequest[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const refreshVersion = useRef(0);

  const refresh = useCallback(async (silent = false) => {
    const version = ++refreshVersion.current;
    if (!silent) setLoading(true);
    setError('');
    try {
      const result: unknown = await adminApi<unknown>(
        `/api/admin/wallet-top-ups?limit=${PAGE_SIZE}&offset=${offset}`,
      );
      if (typeof result !== 'object' || result === null
        || !Array.isArray((result as Record<string, unknown>).requests)
        || typeof (result as Record<string, unknown>).pending_count !== 'number'
        || !Number.isSafeInteger((result as Record<string, unknown>).pending_count)
        || ((result as Record<string, unknown>).pending_count as number) < 0
        || typeof (result as Record<string, unknown>).total_count !== 'number'
        || !Number.isSafeInteger((result as Record<string, unknown>).total_count)
        || ((result as Record<string, unknown>).total_count as number) < 0) {
        throw new Error('The server returned invalid wallet top-up requests.');
      }
      const response = result as { requests: unknown[]; pending_count: number; total_count: number };
      if (!response.requests.every(isTopUpRequest)) {
        throw new Error('The server returned invalid wallet top-up requests.');
      }
      if (refreshVersion.current !== version) return;
      setRequests(response.requests);
      setPendingCount(response.pending_count);
      setTotalCount(response.total_count);
    } catch (loadError: unknown) {
      if (refreshVersion.current === version) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load top-up requests.');
      }
    } finally {
      if (refreshVersion.current === version) setLoading(false);
    }
  }, [offset]);

  useEffect(() => {
    void Promise.resolve().then(() => refresh());
    const refreshTimer = setInterval(() => {
      void refresh(true);
    }, 15000);
    return () => {
      clearInterval(refreshTimer);
      refreshVersion.current += 1;
    };
  }, [refresh]);

  const review = async (request: TopUpRequest, decision: 'approved' | 'rejected') => {
    setActionId(request.id);
    setError('');
    setNotice('');
    try {
      await adminApi(`/api/admin/wallet-top-ups/${request.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setNotice(decision === 'approved'
        ? 'Transfer approved; wallet balance credited.'
        : 'Top-up request rejected; wallet balance was not changed.');
      await refresh();
    } catch (reviewError: unknown) {
      setError(reviewError instanceof Error ? reviewError.message : 'Could not review this top-up request.');
    } finally {
      setActionId(null);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <View style={styles.content}>
        <View style={styles.topBar}>
          <View style={styles.heading}>
            <View style={styles.iconBox}>
              <Ionicons name="wallet-outline" size={20} color={COLORS.lime} />
            </View>
            <View style={styles.headingCopy}>
              <Text style={styles.eyebrow}>WALLET REVIEW</Text>
              <Text style={styles.title}>Top-up requests</Text>
            </View>
          </View>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.closeButton}>
            <Ionicons name="arrow-back-outline" size={15} color={COLORS.green} />
            <Text style={styles.closeText}>Back to admin</Text>
          </Pressable>
        </View>

        <View style={styles.summary}>
          <Text style={styles.summaryLabel}>AWAITING REVIEW</Text>
          <Text style={styles.summaryValue}>{pendingCount}</Text>
          <Text style={styles.copy}>
            Review the payment screenshot and verify the transfer with your payment provider before approving. Approval credits the driver wallet.
          </Text>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}
        {loading ? <ActivityIndicator color={COLORS.green} /> : null}
        {!loading && requests.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="receipt-outline" size={24} color={COLORS.muted} />
            <Text style={styles.emptyText}>No top-up requests have been submitted.</Text>
          </View>
        ) : null}
        {requests.map((request) => (
          <View key={request.id} style={styles.requestCard}>
            <View style={styles.requestHeader}>
              <View style={styles.requestCopy}>
                <Text style={styles.amount}>{formatPkr(request.amount_pkr)}</Text>
                <Text style={styles.driverName}>{request.display_name || 'Driver'}</Text>
                <Text style={styles.detail}>{request.email}</Text>
              </View>
              <View style={[
                styles.statusBadge,
                request.status === 'approved'
                  ? styles.statusApproved
                  : request.status === 'rejected'
                    ? styles.statusRejected
                    : styles.statusPending,
              ]}>
                <Text style={[
                  styles.statusText,
                  request.status === 'approved'
                    ? styles.statusTextApproved
                    : request.status === 'rejected'
                      ? styles.statusTextRejected
                      : styles.statusTextPending,
                ]}>
                  {request.status.toUpperCase()}
                </Text>
              </View>
            </View>
            <View style={styles.divider} />
            <Text style={styles.detail}>Method · {request.payment_method}</Text>
            <Text style={styles.detail}>Submitted · {formatDate(request.created_at)}</Text>
            {request.transaction_reference ? (
              <>
                <Text style={styles.referenceLabel}>TRANSFER REFERENCE</Text>
                <Text selectable style={styles.reference}>{request.transaction_reference}</Text>
              </>
            ) : null}
            {request.receipt_url ? (
              <View style={styles.receiptContainer}>
                <Text style={styles.referenceLabel}>PAYMENT SCREENSHOT</Text>
                <Image
                  accessibilityLabel={`Payment screenshot for ${request.display_name || 'driver'} top-up`}
                  source={{ uri: request.receipt_url }}
                  style={styles.receiptImage}
                  resizeMode="contain"
                />
              </View>
            ) : (
              <Text style={styles.detail}>No screenshot attached (request submitted using the older form).</Text>
            )}
            {request.reviewed_by ? (
              <Text style={styles.detail}>
                Reviewed by {request.reviewed_by}
                {request.reviewed_at ? ` · ${formatDate(request.reviewed_at)}` : ''}
              </Text>
            ) : null}
            {request.status === 'pending' ? (
              <View style={styles.actions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={actionId !== null}
                  onPress={() => void review(request, 'rejected')}
                  style={[styles.rejectButton, actionId !== null && styles.disabled]}
                >
                  {actionId === request.id
                    ? <ActivityIndicator color={COLORS.red} />
                    : <Text style={styles.rejectText}>Reject</Text>}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={actionId !== null}
                  onPress={() => void review(request, 'approved')}
                  style={[styles.approveButton, actionId !== null && styles.disabled]}
                >
                  {actionId === request.id
                    ? <ActivityIndicator color={COLORS.white} />
                    : <Text style={styles.approveText}>Approve and credit</Text>}
                </Pressable>
              </View>
            ) : null}
          </View>
        ))}
        {totalCount > PAGE_SIZE ? (
          <View style={styles.pagination}>
            <Pressable
              accessibilityRole="button"
              disabled={offset === 0 || loading}
              onPress={() => setOffset((current) => Math.max(0, current - PAGE_SIZE))}
              style={[styles.pageButton, (offset === 0 || loading) && styles.disabled]}
            >
              <Text style={styles.refreshText}>Previous</Text>
            </Pressable>
            <Text style={styles.pageText}>
              {offset + 1}–{Math.min(offset + requests.length, totalCount)} of {totalCount}
            </Text>
            <Pressable
              accessibilityRole="button"
              disabled={offset + PAGE_SIZE >= totalCount || loading}
              onPress={() => setOffset((current) => current + PAGE_SIZE)}
              style={[styles.pageButton, (offset + PAGE_SIZE >= totalCount || loading) && styles.disabled]}
            >
              <Text style={styles.refreshText}>Next</Text>
            </Pressable>
          </View>
        ) : null}
        <Pressable accessibilityRole="button" onPress={() => void refresh()} style={styles.refreshButton}>
          <Text style={styles.refreshText}>Refresh requests</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, padding: 18, paddingTop: 22, paddingBottom: 40, backgroundColor: COLORS.paper },
  content: { width: '100%', maxWidth: 900, alignSelf: 'center', gap: 12 },
  topBar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, marginBottom: 5 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  iconBox: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: COLORS.green },
  headingCopy: { gap: 3 },
  eyebrow: { color: COLORS.green, fontSize: 9, fontWeight: '900', letterSpacing: 1.3 },
  title: { color: COLORS.ink, fontSize: 21, fontWeight: '900' },
  closeButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 10, backgroundColor: COLORS.white },
  closeText: { color: COLORS.green, fontSize: 10, fontWeight: '800' },
  summary: { padding: 16, borderRadius: 16, backgroundColor: COLORS.green, gap: 5 },
  summaryLabel: { color: COLORS.lime, fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  summaryValue: { color: COLORS.white, fontSize: 25, fontWeight: '900' },
  copy: { color: COLORS.white, fontSize: 11, lineHeight: 17 },
  error: { padding: 11, borderRadius: 10, color: COLORS.red, backgroundColor: '#FBE9E8', fontSize: 11, lineHeight: 16 },
  notice: { padding: 11, borderRadius: 10, color: COLORS.green, backgroundColor: COLORS.lime, fontSize: 11, lineHeight: 16 },
  empty: { alignItems: 'center', padding: 24, borderRadius: 14, backgroundColor: COLORS.white, gap: 8 },
  emptyText: { color: COLORS.muted, fontSize: 11 },
  requestCard: { padding: 15, borderWidth: 1, borderColor: COLORS.line, borderRadius: 15, backgroundColor: COLORS.white, gap: 9 },
  requestHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  requestCopy: { flex: 1, gap: 3 },
  amount: { color: COLORS.ink, fontSize: 18, fontWeight: '900' },
  driverName: { color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  detail: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  statusBadge: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 18 },
  statusApproved: { backgroundColor: COLORS.lime },
  statusRejected: { backgroundColor: '#FBE9E8' },
  statusPending: { backgroundColor: '#FFF2E5' },
  statusText: { fontSize: 8, fontWeight: '900' },
  statusTextApproved: { color: COLORS.green },
  statusTextRejected: { color: COLORS.red },
  statusTextPending: { color: COLORS.orange },
  divider: { height: 1, backgroundColor: COLORS.line },
  referenceLabel: { marginTop: 2, color: COLORS.muted, fontSize: 8, fontWeight: '900', letterSpacing: 0.8 },
  reference: { color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  receiptContainer: { gap: 5, padding: 9, borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, backgroundColor: '#F8FBFA' },
  receiptImage: { width: '100%', height: 220 },
  actions: { flexDirection: 'row', gap: 9, marginTop: 5 },
  rejectButton: { minHeight: 42, flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#F1C9C6', borderRadius: 10, backgroundColor: '#FFF8F7' },
  rejectText: { color: COLORS.red, fontSize: 10, fontWeight: '900' },
  approveButton: { minHeight: 42, flex: 1.5, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: COLORS.green },
  approveText: { color: COLORS.white, fontSize: 10, fontWeight: '900' },
  disabled: { opacity: 0.6 },
  refreshButton: { minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: COLORS.lime },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  pageButton: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 9, backgroundColor: COLORS.white },
  pageText: { color: COLORS.muted, fontSize: 9, fontWeight: '700' },
  refreshText: { color: COLORS.green, fontSize: 10, fontWeight: '900' },
});
