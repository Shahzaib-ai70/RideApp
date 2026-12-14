import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Pressable, Text, TextInput } from './AppText';
import { useAuth } from '../lib/AuthContext';
import { apiRequest } from '../lib/api';
import { createNativeFilePart, type NativeFilePart } from './driver-upload';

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

type WalletPaymentMethod = {
  id: string;
  name: string;
  is_cash: boolean;
  payment_instructions: string;
  selected: boolean;
};

type WalletTopUpRequest = {
  id: string;
  amount_pkr: number;
  transaction_reference: string | null;
  receipt_attached: boolean;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  reviewed_at: string | null;
  payment_method: string;
};

type DriverOwnedPaymentMethod = {
  id: string;
  name: string;
  payment_details: string;
  is_cash: boolean;
};

type SelectedReceipt = {
  name: string;
  mimeType: string;
  uri: string;
  file?: ExpoFile;
  webFile?: File;
};

const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

function appendSelectedReceipt(formData: FormData, receipt: SelectedReceipt) {
  if (Platform.OS === 'web') {
    if (!receipt.webFile) {
      throw new Error('Could not read the selected screenshot. Please choose it again.');
    }
    formData.append('receipt', receipt.webFile, receipt.name);
    return;
  }
  const file = receipt.file;
  if (!file) {
    throw new Error('Could not read the selected screenshot. Please choose it again.');
  }
  const filePart = createNativeFilePart(
    receipt.uri,
    async () => new Uint8Array(await file.arrayBuffer()),
    receipt.name,
    receipt.mimeType,
  );
  const nativeFormData = formData as FormData & {
    append(name: string, value: NativeFilePart, fileName?: string): void;
  };
  nativeFormData.append('receipt', filePart, receipt.name);
}

type WalletData = {
  balance_pkr: string;
  earnings: {
    today_earnings_pkr: string;
    total_earnings_pkr: string;
  };
  payment_methods: WalletPaymentMethod[];
  selected_payment_method_ids: string[];
  accepted_payment_methods: DriverOwnedPaymentMethod[];
  top_up_requests: WalletTopUpRequest[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isWalletData(value: unknown): value is WalletData {
  if (!isRecord(value) || typeof value.balance_pkr !== 'string'
    || !isRecord(value.earnings)
    || typeof value.earnings.today_earnings_pkr !== 'string'
    || typeof value.earnings.total_earnings_pkr !== 'string'
    || !Array.isArray(value.payment_methods)
    || !Array.isArray(value.selected_payment_method_ids)
    || !value.selected_payment_method_ids.every((id) => typeof id === 'string')
    || !Array.isArray(value.accepted_payment_methods)
    || !Array.isArray(value.top_up_requests)) return false;
  const validMethods = value.payment_methods.every((method: unknown) =>
    isRecord(method)
      && typeof method.id === 'string'
      && typeof method.name === 'string'
      && typeof method.is_cash === 'boolean'
      && typeof method.payment_instructions === 'string'
      && typeof method.selected === 'boolean');
  const validRequests = value.top_up_requests.every((request: unknown) =>
    isRecord(request)
      && typeof request.id === 'string'
      && typeof request.amount_pkr === 'number'
      && Number.isSafeInteger(request.amount_pkr)
      && (typeof request.transaction_reference === 'string' || request.transaction_reference === null)
      && typeof request.receipt_attached === 'boolean'
      && (request.status === 'pending' || request.status === 'approved' || request.status === 'rejected')
      && typeof request.created_at === 'string'
      && (typeof request.reviewed_at === 'string' || request.reviewed_at === null)
      && typeof request.payment_method === 'string');
  const validAcceptedMethods = value.accepted_payment_methods.every((method: unknown) =>
    isRecord(method)
      && typeof method.id === 'string'
      && typeof method.name === 'string'
      && typeof method.payment_details === 'string'
      && typeof method.is_cash === 'boolean');
  return validMethods && validRequests && validAcceptedMethods
    && Number.isSafeInteger(Number(value.balance_pkr))
    && Number.isSafeInteger(Number(value.earnings.today_earnings_pkr))
    && Number.isSafeInteger(Number(value.earnings.total_earnings_pkr));
}

function formatPkr(amount: number) {
  return `PKR ${Math.round(amount).toLocaleString()}`;
}

function formatDate(value: string) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString() : 'Time unavailable';
}

export default function DriverPaymentsScreen({
  mode = 'payment-methods',
}: {
  mode?: 'dashboard' | 'payment-methods';
}) {
  const router = useRouter();
  const { session } = useAuth();
  const [data, setData] = useState<WalletData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showTopUp, setShowTopUp] = useState(false);
  const [topUpMethodId, setTopUpMethodId] = useState('');
  const [amount, setAmount] = useState('');
  const [receipt, setReceipt] = useState<SelectedReceipt | null>(null);
  const [pickingReceipt, setPickingReceipt] = useState(false);
  const [submittingTopUp, setSubmittingTopUp] = useState(false);
  const [newMethodName, setNewMethodName] = useState('');
  const [newMethodDetails, setNewMethodDetails] = useState('');
  const [savingMethod, setSavingMethod] = useState(false);
  const [removingMethodId, setRemovingMethodId] = useState('');

  const refresh = useCallback(async () => {
    if (!session) {
      setData(null);
      setError('Sign in with an approved driver account to view your wallet.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result: unknown = await apiRequest('/driver/wallet');
      if (!isWalletData(result)) {
        throw new Error('The server returned invalid wallet information.');
      }
      setData(result);
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load wallet information.');
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    void Promise.resolve().then(refresh);
  }, [refresh]);

  const addPaymentMethod = async () => {
    const name = newMethodName.trim();
    const paymentDetails = newMethodDetails.trim();
    if (name.length < 2 || name.length > 40 || paymentDetails.length < 3 || paymentDetails.length > 500) {
      setError('Enter a method name (2–40 characters) and payment details (3–500 characters).');
      return;
    }
    setSavingMethod(true);
    setError('');
    setNotice('');
    try {
      const result: unknown = await apiRequest('/driver/custom-payment-methods', {
        method: 'POST',
        body: JSON.stringify({ name, payment_details: paymentDetails }),
      });
      if (!isRecord(result) || !isRecord(result.payment_method)
        || typeof result.payment_method.id !== 'string'
        || typeof result.payment_method.name !== 'string'
        || typeof result.payment_method.payment_details !== 'string') {
        throw new Error('The server returned invalid payment method information.');
      }
      const savedMethod: DriverOwnedPaymentMethod = {
        id: result.payment_method.id,
        name: result.payment_method.name,
        payment_details: result.payment_method.payment_details,
        is_cash: false,
      };
      setData((current) => current ? {
        ...current,
        accepted_payment_methods: [
          ...current.accepted_payment_methods.filter((method) => !method.is_cash),
          savedMethod,
          ...current.accepted_payment_methods.filter((method) => method.is_cash),
        ],
      } : current);
      setNewMethodName('');
      setNewMethodDetails('');
      setNotice('Your payment method has been added.');
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not add your payment method.');
    } finally {
      setSavingMethod(false);
    }
  };

  const removePaymentMethod = async (methodId: string) => {
    setRemovingMethodId(methodId);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/driver/custom-payment-methods/${methodId}`, { method: 'DELETE' });
      setData((current) => current ? {
        ...current,
        accepted_payment_methods: current.accepted_payment_methods.filter(
          (method) => method.id !== methodId,
        ),
      } : current);
      setNotice('Your payment method has been removed.');
    } catch (removeError: unknown) {
      setError(removeError instanceof Error ? removeError.message : 'Could not remove your payment method.');
    } finally {
      setRemovingMethodId('');
    }
  };

  const topUpMethods = (data?.payment_methods ?? []).filter((method) =>
    !method.is_cash && method.payment_instructions.trim().length > 0);
  const hasPendingTopUp = data?.top_up_requests.some((request) => request.status === 'pending') ?? false;

  const openTopUp = () => {
    setShowTopUp(true);
    if (!topUpMethodId && topUpMethods[0]) setTopUpMethodId(topUpMethods[0].id);
    setError('');
    setNotice('');
  };

  const pickReceipt = async () => {
    setPickingReceipt(true);
    setError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/jpeg', 'image/png'],
        copyToCacheDirectory: true,
        multiple: false,
        base64: false,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const extension = asset.name.split('.').pop()?.toLowerCase();
      const mimeType = asset.mimeType?.toLowerCase()
        ?? (extension === 'jpg' || extension === 'jpeg'
          ? 'image/jpeg'
          : extension === 'png'
            ? 'image/png'
            : '');
      if (!['image/jpeg', 'image/png'].includes(mimeType)) {
        throw new Error('Choose a JPG or PNG payment screenshot.');
      }
      const webFile = Platform.OS === 'web' ? asset.file : undefined;
      const file = Platform.OS === 'web' ? undefined : new ExpoFile(asset.uri);
      const size = asset.size ?? webFile?.size ?? 0;
      if (!Number.isFinite(size) || size <= 0 || size > MAX_RECEIPT_BYTES) {
        throw new Error('The screenshot must be larger than 0 bytes and no more than 10 MB.');
      }
      setReceipt({
        name: asset.name,
        mimeType,
        uri: asset.uri,
        ...(file ? { file } : {}),
        ...(webFile ? { webFile } : {}),
      });
    } catch (pickError: unknown) {
      setError(pickError instanceof Error ? pickError.message : 'Could not open the screenshot picker.');
    } finally {
      setPickingReceipt(false);
    }
  };

  const submitTopUp = async () => {
    const amountPkr = Number(amount);
    const method = topUpMethods.find((item) => item.id === topUpMethodId);
    if (!method || !Number.isSafeInteger(amountPkr) || amountPkr < 1 || amountPkr > 1000000
      || !receipt) {
      setError('Choose a top-up method, enter a valid amount, and attach the payment screenshot.');
      return;
    }
    setSubmittingTopUp(true);
    setError('');
    setNotice('');
    try {
      const formData = new FormData();
      formData.append('payment_method_id', method.id);
      formData.append('amount_pkr', String(amountPkr));
      appendSelectedReceipt(formData, receipt);
      await apiRequest('/driver/wallet/top-ups', {
        method: 'POST',
        body: formData,
      });
      setAmount('');
      setReceipt(null);
      setNotice('Top-up request submitted with your screenshot. Your balance changes only after admin approval.');
      setShowTopUp(false);
      await refresh();
    } catch (submitError: unknown) {
      setError(submitError instanceof Error ? submitError.message : 'Could not submit the top-up request.');
    } finally {
      setSubmittingTopUp(false);
    }
  };

  const content = (
    <View style={styles.content}>
          {mode === 'payment-methods' ? (
          <View style={styles.topBar}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.replace('/driver')}
              style={styles.backButton}
            >
              <Ionicons name="arrow-back" size={19} color={COLORS.green} />
              <Text style={styles.backText}>Driver dashboard</Text>
            </Pressable>
            <View>
              <Text style={styles.eyebrow}>DRIVER ACCOUNT</Text>
              <Text style={styles.title}>Payment methods</Text>
            </View>
          </View>
          ) : null}

          {loading ? <ActivityIndicator color={COLORS.green} /> : null}
          {error && !data ? (
            <View style={styles.errorCard}>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable accessibilityRole="button" onPress={() => void refresh()}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : null}
          {data ? (
            <>
              {mode === 'payment-methods' ? (
              <View style={styles.earningsRow}>
                <View style={styles.earningCard}>
                  <Text style={styles.earningLabel}>TODAY’S RIDE EARNINGS</Text>
                  <Text style={styles.earningAmount}>
                    {formatPkr(Number(data.earnings.today_earnings_pkr))}
                  </Text>
                  <Text style={styles.earningFootnote}>Completed ride fares · Pakistan time</Text>
                </View>
                <View style={styles.earningCard}>
                  <Text style={styles.earningLabel}>TOTAL RIDE EARNINGS</Text>
                  <Text style={styles.earningAmount}>
                    {formatPkr(Number(data.earnings.total_earnings_pkr))}
                  </Text>
                  <Text style={styles.earningFootnote}>Total fare from completed rides</Text>
                </View>
              </View>
              ) : null}

              {mode === 'dashboard' ? (
              <View style={styles.dashboardStack}>
              <View style={styles.walletCard}>
                <View style={styles.walletCopy}>
                  <Text style={styles.walletLabel}>WALLET BALANCE</Text>
                  <Text style={styles.walletAmount}>{formatPkr(Number(data.balance_pkr))}</Text>
                  <Text style={styles.walletFootnote}>Pending top-ups are not included in this balance.</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  disabled={hasPendingTopUp}
                  onPress={openTopUp}
                  style={[styles.topUpButton, hasPendingTopUp && styles.disabled]}
                >
                  <Ionicons name="add-circle-outline" size={17} color={COLORS.green} />
                  <Text style={styles.topUpButtonText}>
                    {hasPendingTopUp ? 'Pending review' : 'Top up'}
                  </Text>
                </Pressable>
              </View>

              {mode === 'dashboard' ? (
                <Modal
                  animationType="slide"
                  onRequestClose={() => setShowTopUp(false)}
                  visible={showTopUp}
                >
                  <SafeAreaView edges={['top', 'bottom']} style={styles.modalRoot}>
                    <View style={styles.modalHeader}>
                      <View style={styles.modalHeading}>
                        <Text style={styles.eyebrow}>DRIVER WALLET</Text>
                        <Text style={styles.modalTitle}>Top up balance</Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Close top-up"
                        onPress={() => setShowTopUp(false)}
                        style={styles.modalClose}
                      >
                        <Ionicons name="close" size={22} color={COLORS.ink} />
                      </Pressable>
                    </View>
                    <ScrollView contentContainerStyle={styles.modalContent} keyboardShouldPersistTaps="handled">
                      {!hasPendingTopUp ? (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Request a wallet top-up</Text>
                  <Text style={styles.copy}>
                    Transfer the amount using one of the methods below, then attach a screenshot of the successful payment. Your wallet is credited only after admin approval.
                  </Text>
                  {!topUpMethods.length ? (
                    <Text style={styles.warning}>
                      Top-up instructions are not available yet. Contact support or try again later.
                    </Text>
                  ) : (
                    <>
                      <Text style={styles.fieldLabel}>PAYMENT METHOD</Text>
                      {topUpMethods.map((method) => (
                        <Pressable
                          key={method.id}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: topUpMethodId === method.id }}
                          onPress={() => setTopUpMethodId(method.id)}
                          style={[
                            styles.topUpMethod,
                            topUpMethodId === method.id && styles.topUpMethodSelected,
                          ]}
                        >
                          <View style={styles.topUpMethodHeader}>
                            <View style={[
                              styles.topUpMethodIcon,
                              topUpMethodId === method.id && styles.topUpMethodIconSelected,
                            ]}>
                              <Ionicons
                                name="wallet-outline"
                                size={18}
                                color={topUpMethodId === method.id ? COLORS.green : COLORS.muted}
                              />
                            </View>
                            <View style={styles.topUpMethodCopy}>
                              <Text style={styles.topUpMethodName}>{method.name}</Text>
                              <Text style={styles.topUpMethodSubtitle}>Payment account details</Text>
                            </View>
                            <View style={[
                              styles.topUpMethodSelection,
                              topUpMethodId === method.id && styles.topUpMethodSelectionActive,
                            ]}>
                              <Ionicons
                                name={topUpMethodId === method.id ? 'checkmark' : 'ellipse-outline'}
                                size={14}
                                color={topUpMethodId === method.id ? COLORS.white : COLORS.muted}
                              />
                              {topUpMethodId === method.id ? (
                                <Text style={styles.topUpMethodSelectionText}>Selected</Text>
                              ) : null}
                            </View>
                          </View>
                          <Text selectable style={styles.instructions}>{method.payment_instructions}</Text>
                        </Pressable>
                      ))}
                      <Text style={styles.fieldLabel}>AMOUNT (PKR)</Text>
                      <TextInput
                        accessibilityLabel="Top-up amount in Pakistani rupees"
                        keyboardType="number-pad"
                        maxLength={7}
                        onChangeText={(value) => setAmount(value.replace(/\D/g, ''))}
                        placeholder="Enter amount"
                        style={styles.input}
                        value={amount}
                      />
                      <Text style={styles.fieldLabel}>PAYMENT SCREENSHOT</Text>
                      <Text style={styles.copy}>Attach a JPG or PNG image, up to 10 MB. Only admins can view it.</Text>
                      {receipt ? (
                        <View style={styles.receiptCard}>
                          <Image
                            accessibilityLabel="Selected payment screenshot preview"
                            source={{ uri: receipt.uri }}
                            style={styles.receiptPreview}
                            resizeMode="contain"
                          />
                          <Text numberOfLines={1} style={styles.receiptName}>{receipt.name}</Text>
                          <Pressable
                            accessibilityRole="button"
                            disabled={submittingTopUp}
                            onPress={() => setReceipt(null)}
                            style={styles.removeReceiptButton}
                          >
                            <Text style={styles.removeReceiptText}>Remove screenshot</Text>
                          </Pressable>
                        </View>
                      ) : (
                        <Pressable
                          accessibilityRole="button"
                          disabled={pickingReceipt || submittingTopUp}
                          onPress={() => void pickReceipt()}
                          style={[
                            styles.pickReceiptButton,
                            (pickingReceipt || submittingTopUp) && styles.disabled,
                          ]}
                        >
                          {pickingReceipt
                            ? <ActivityIndicator color={COLORS.green} />
                            : (
                              <>
                                <Ionicons name="image-outline" size={17} color={COLORS.green} />
                                <Text style={styles.pickReceiptText}>Choose screenshot</Text>
                              </>
                            )}
                        </Pressable>
                      )}
                      <Pressable
                        accessibilityRole="button"
                        disabled={submittingTopUp || pickingReceipt}
                        onPress={() => void submitTopUp()}
                        style={[
                          styles.submitButton,
                          (submittingTopUp || pickingReceipt) && styles.disabled,
                        ]}
                      >
                        {submittingTopUp
                          ? <ActivityIndicator color={COLORS.white} />
                          : <Text style={styles.submitButtonText}>Submit for verification</Text>}
                      </Pressable>
                    </>
                  )}
                </View>
                      ) : null}
                      {error ? <Text style={styles.inlineError}>{error}</Text> : null}
                      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
                    </ScrollView>
                  </SafeAreaView>
                </Modal>
              ) : null}
              {hasPendingTopUp ? (
                <View style={styles.pendingCard}>
                  <Ionicons name="time-outline" size={18} color={COLORS.orange} />
                  <Text style={styles.pendingCopy}>
                    Your top-up request is waiting for admin review. You can submit another after it is reviewed.
                  </Text>
                </View>
              ) : null}
              </View>
              ) : null}

              {mode === 'payment-methods' && error ? <Text style={styles.inlineError}>{error}</Text> : null}
              {mode === 'payment-methods' && notice ? <Text style={styles.notice}>{notice}</Text> : null}
              {mode === 'dashboard' && !showTopUp && notice ? <Text style={styles.notice}>{notice}</Text> : null}

              {mode === 'payment-methods' ? (
              <View style={styles.card}>
                <View style={styles.sectionHeading}>
                  <View style={styles.sectionIcon}>
                    <Ionicons name="card-outline" size={18} color={COLORS.green} />
                  </View>
                  <View style={styles.sectionCopy}>
                    <Text style={styles.cardTitle}>Your accepted payment methods</Text>
                    <Text style={styles.copy}>
                      Add your own payment details for riders. Sawaari’s payment accounts are only used for wallet top-ups.
                    </Text>
                  </View>
                </View>
                <View style={[styles.methodRow, styles.methodRowSelected]}>
                  <View style={[styles.methodCheck, styles.methodCheckSelected]}>
                    <Ionicons name="checkmark" size={14} color={COLORS.white} />
                  </View>
                  <View style={styles.methodCopy}>
                    <Text style={styles.methodName}>Cash</Text>
                    <Text style={styles.methodSelectionHint}>Accepted from riders</Text>
                  </View>
                </View>
                {data.accepted_payment_methods.filter((method) => !method.is_cash).map((method) => (
                  <View key={method.id} style={[styles.methodRow, styles.methodRowSelected]}>
                    <View style={[styles.methodCheck, styles.methodCheckSelected]}>
                      <Ionicons name="checkmark" size={14} color={COLORS.white} />
                    </View>
                    <View style={styles.methodCopy}>
                      <Text style={styles.methodName}>{method.name}</Text>
                      <Text style={styles.methodSelectionHint}>Added by you</Text>
                      <Text style={styles.methodDetailsLabel}>PAYMENT DETAILS</Text>
                      <Text selectable style={styles.instructions}>{method.payment_details}</Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${method.name}`}
                      disabled={Boolean(removingMethodId) || savingMethod}
                      onPress={() => void removePaymentMethod(method.id)}
                      style={styles.removeMethodButton}
                    >
                      {removingMethodId === method.id
                        ? <ActivityIndicator color={COLORS.red} size="small" />
                        : <Ionicons name="trash-outline" size={17} color={COLORS.red} />}
                    </Pressable>
                  </View>
                ))}
                <Text style={styles.fieldLabel}>ADD A PAYMENT METHOD</Text>
                <Text style={styles.methodDetailsLabel}>METHOD NAME</Text>
                <TextInput
                  accessibilityLabel="Payment method name"
                  autoCapitalize="words"
                  maxLength={40}
                  onChangeText={setNewMethodName}
                  placeholder="For example, Easypaisa or bank transfer"
                  style={styles.input}
                  value={newMethodName}
                />
                <Text style={styles.methodDetailsLabel}>PAYMENT DETAILS</Text>
                <TextInput
                  accessibilityLabel="Payment details"
                  maxLength={500}
                  multiline
                  onChangeText={setNewMethodDetails}
                  placeholder="Enter your account name, number, or other payment instructions"
                  style={[styles.input, styles.methodDetailsInput]}
                  value={newMethodDetails}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={savingMethod || Boolean(removingMethodId)}
                  onPress={() => void addPaymentMethod()}
                  style={[styles.saveButton, (savingMethod || Boolean(removingMethodId)) && styles.disabled]}
                >
                  {savingMethod
                    ? <ActivityIndicator color={COLORS.white} />
                    : <Text style={styles.saveButtonText}>Add payment method</Text>}
                </Pressable>
              </View>
              ) : null}

              {mode === 'dashboard' ? (
              <View style={styles.card}>
                <View style={styles.sectionHeading}>
                  <View style={styles.sectionIcon}>
                    <Ionicons name="receipt-outline" size={18} color={COLORS.green} />
                  </View>
                  <View style={styles.sectionCopy}>
                    <Text style={styles.cardTitle}>Top-up history</Text>
                    <Text style={styles.copy}>Admin reviews each payment screenshot before adding funds.</Text>
                  </View>
                </View>
                {!data.top_up_requests.length ? (
                  <Text style={styles.copy}>Your top-up requests will appear here.</Text>
                ) : data.top_up_requests.map((request) => (
                  <View key={request.id} style={styles.historyRow}>
                    <View style={styles.historyCopy}>
                      <Text style={styles.historyAmount}>{formatPkr(request.amount_pkr)}</Text>
                      <Text style={styles.historyDetail}>
                        {request.payment_method} · {formatDate(request.created_at)}
                      </Text>
                      {request.transaction_reference ? (
                        <Text selectable style={styles.historyDetail}>
                          Reference · {request.transaction_reference}
                        </Text>
                      ) : request.receipt_attached ? (
                        <Text style={styles.historyDetail}>Payment screenshot submitted</Text>
                      ) : null}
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
                ))}
              </View>
              ) : null}
            </>
          ) : null}
    </View>
  );

  if (mode === 'dashboard') return content;

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.screen}>
        {content}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.paper },
  modalRoot: { flex: 1, backgroundColor: COLORS.paper },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.line, backgroundColor: COLORS.white },
  modalHeading: { gap: 3 },
  modalTitle: { color: COLORS.ink, fontSize: 20, fontWeight: '900' },
  modalClose: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: COLORS.paper },
  modalContent: { width: '100%', maxWidth: 760, alignSelf: 'center', flexGrow: 1, gap: 12, padding: 16, paddingBottom: 32 },
  screen: { flexGrow: 1, padding: 16, paddingTop: 16, paddingBottom: 32 },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', gap: 12 },
  dashboardStack: { gap: 12 },
  pendingCard: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 12, borderWidth: 1, borderColor: '#F1D9B8', borderRadius: 12, backgroundColor: '#FFF8F0' },
  pendingCopy: { flex: 1, color: COLORS.orange, fontSize: 10, lineHeight: 15 },
  topBar: { gap: 9, marginBottom: 2 },
  backButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, paddingVertical: 6 },
  backText: { color: COLORS.green, fontSize: 11, fontWeight: '800' },
  eyebrow: { color: COLORS.green, fontSize: 9, fontWeight: '900', letterSpacing: 1.1 },
  title: { color: COLORS.ink, fontSize: 22, fontWeight: '900' },
  earningsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  earningCard: { flex: 1, minWidth: 145, padding: 14, borderRadius: 15, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.line },
  earningLabel: { color: COLORS.muted, fontSize: 8, fontWeight: '900', letterSpacing: 0.6 },
  earningAmount: { marginTop: 7, color: COLORS.green, fontSize: 18, fontWeight: '900' },
  earningFootnote: { marginTop: 4, color: COLORS.muted, fontSize: 9, lineHeight: 13 },
  walletCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 17, backgroundColor: COLORS.green },
  walletCopy: { flex: 1 },
  walletLabel: { color: COLORS.lime, fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  walletAmount: { marginTop: 4, color: COLORS.white, fontSize: 25, fontWeight: '900' },
  walletFootnote: { marginTop: 4, color: '#D5E6DA', fontSize: 9, lineHeight: 13 },
  topUpButton: { minHeight: 41, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 12, borderRadius: 10, backgroundColor: COLORS.white },
  topUpButtonText: { color: COLORS.green, fontSize: 11, fontWeight: '900' },
  card: { padding: 15, borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, gap: 10 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 2 },
  sectionIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#E2F5EF' },
  sectionCopy: { flex: 1, gap: 3 },
  cardTitle: { color: COLORS.ink, fontSize: 14, fontWeight: '900' },
  copy: { color: COLORS.muted, fontSize: 10, lineHeight: 16 },
  warning: { color: COLORS.orange, fontSize: 11, lineHeight: 17 },
  fieldLabel: { marginTop: 2, color: COLORS.muted, fontSize: 8, fontWeight: '900', letterSpacing: 0.8 },
  topUpMethod: { gap: 10, padding: 12, borderWidth: 1, borderColor: COLORS.line, borderRadius: 13, backgroundColor: COLORS.white },
  topUpMethodSelected: { borderColor: COLORS.green, backgroundColor: '#F4FBF8', shadowColor: COLORS.green, shadowOpacity: 0.1, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  topUpMethodHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  topUpMethodIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: COLORS.paper },
  topUpMethodIconSelected: { backgroundColor: COLORS.lime },
  topUpMethodCopy: { flex: 1, gap: 3 },
  topUpMethodName: { color: COLORS.ink, fontSize: 12, fontWeight: '900' },
  topUpMethodSubtitle: { color: COLORS.muted, fontSize: 9 },
  topUpMethodSelection: { minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 7, borderRadius: 14, backgroundColor: COLORS.paper },
  topUpMethodSelectionActive: { backgroundColor: COLORS.green },
  topUpMethodSelectionText: { color: COLORS.white, fontSize: 8, fontWeight: '900' },
  instructions: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  input: { minHeight: 43, paddingHorizontal: 11, borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, color: COLORS.ink, fontSize: 11 },
  receiptCard: { alignItems: 'center', gap: 7, padding: 10, borderWidth: 1, borderColor: COLORS.line, borderRadius: 11, backgroundColor: '#F8FBFA' },
  receiptPreview: { width: '100%', height: 180 },
  receiptName: { width: '100%', color: COLORS.ink, fontSize: 10, textAlign: 'center' },
  pickReceiptButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1, borderColor: COLORS.green, borderRadius: 10, backgroundColor: '#F4FBF8' },
  pickReceiptText: { color: COLORS.green, fontSize: 11, fontWeight: '900' },
  removeReceiptButton: { minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  removeReceiptText: { color: COLORS.red, fontSize: 10, fontWeight: '800' },
  submitButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 3, borderRadius: 10, backgroundColor: COLORS.green },
  submitButtonText: { color: COLORS.white, fontSize: 11, fontWeight: '900' },
  disabled: { opacity: 0.55 },
  errorCard: { padding: 12, borderRadius: 11, backgroundColor: '#FBE9E8', gap: 6 },
  errorText: { color: COLORS.red, fontSize: 11, lineHeight: 16 },
  retryText: { color: COLORS.green, fontSize: 11, fontWeight: '900' },
  inlineError: { color: COLORS.red, fontSize: 11, lineHeight: 16 },
  notice: { padding: 11, borderRadius: 10, color: COLORS.green, backgroundColor: COLORS.lime, fontSize: 11, lineHeight: 16 },
  methodRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, backgroundColor: COLORS.white },
  methodRowSelected: { borderColor: COLORS.green, backgroundColor: '#F4FBF8' },
  methodCheck: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#A8B9B7', borderRadius: 7, backgroundColor: COLORS.white },
  methodCheckSelected: { borderColor: COLORS.green, backgroundColor: COLORS.green },
  methodCopy: { flex: 1, gap: 4 },
  methodName: { color: COLORS.ink, fontSize: 12, fontWeight: '900' },
  methodSelectionHint: { color: COLORS.green, fontSize: 9, fontWeight: '700' },
  methodDetailsLabel: { marginTop: 3, color: COLORS.muted, fontSize: 8, fontWeight: '900', letterSpacing: 0.6 },
  missingInstructions: { color: COLORS.orange, fontSize: 9, lineHeight: 14 },
  methodDetailsInput: { minHeight: 86, paddingTop: 10, textAlignVertical: 'top' },
  removeMethodButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#FBE9E8' },
  saveButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: COLORS.green },
  saveButtonText: { color: COLORS.white, fontSize: 10, fontWeight: '900' },
  historyRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 9, borderTopWidth: 1, borderTopColor: COLORS.line },
  historyCopy: { flex: 1, gap: 3 },
  historyAmount: { color: COLORS.ink, fontSize: 12, fontWeight: '900' },
  historyDetail: { color: COLORS.muted, fontSize: 9, lineHeight: 14 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 16 },
  statusApproved: { backgroundColor: COLORS.lime },
  statusRejected: { backgroundColor: '#FBE9E8' },
  statusPending: { backgroundColor: '#FFF2E5' },
  statusText: { fontSize: 7, fontWeight: '900' },
  statusTextApproved: { color: COLORS.green },
  statusTextRejected: { color: COLORS.red },
  statusTextPending: { color: COLORS.orange },
});
