import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  FlatList,
  Image,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { logger } from './logger';
import {
  LogEntry,
  LogFilter,
  LogLevel,
  NetworkLogEntry,
  isNetworkLog,
  isPerformanceLog,
} from './types';
import { getRawHeaders } from './rawHeaders';
import {
  canShareScreenshot,
  hasScreenshotProvider,
  shareScreenshot,
  takeScreenshot,
} from './screenshot';
import { copyToClipboard, shareText } from './share';
import { buildCurlCommand } from './curl';
import { buildFetchSnippet } from './format';
import { safeStringify } from './serialize';
import { Icon } from './Icon';
import type { IconName } from './icons';

interface DebugConsoleProps {
  visible: boolean;
  onClose: () => void;
  /** Enable in production builds. Default: only shows in __DEV__ mode */
  enabled?: boolean;
}

const COLORS = {
  background: '#0B0C0E',
  surface: '#15171A',
  raised: '#24272C',
  line: 'rgba(255, 255, 255, 0.08)',
  text: '#F2F3F5',
  secondary: '#A3A9B2',
  muted: '#7F8690',
  accent: '#00D4AA',
  violet: '#9B8CFF',
  warning: '#F5B547',
  error: '#FF6B6B',
};

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });
const MAX_LINES = 14;

const LEVELS: Record<LogLevel, { icon: IconName; color: string }> = {
  [LogLevel.INFO]: { icon: 'info', color: COLORS.violet },
  [LogLevel.WARN]: { icon: 'warning', color: COLORS.warning },
  [LogLevel.ERROR]: { icon: 'error', color: COLORS.error },
  [LogLevel.NETWORK]: { icon: 'network', color: COLORS.accent },
  [LogLevel.PERFORMANCE]: { icon: 'timer', color: COLORS.warning },
};

const FILTERS: Array<{ key: LogFilter; label: string; icon: IconName; color: string }> = [
  { key: 'all', label: 'All', icon: 'list', color: COLORS.violet },
  { key: 'network', label: 'Network', icon: 'network', color: COLORS.accent },
  { key: 'errors', label: 'Errors', icon: 'error', color: COLORS.error },
  { key: 'performance', label: 'Speed', icon: 'timer', color: COLORS.warning },
];

const METHOD_COLORS: Record<string, string> = {
  GET: COLORS.accent,
  POST: COLORS.violet,
  PUT: COLORS.warning,
  PATCH: COLORS.warning,
  DELETE: COLORS.error,
};

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number, length = 2) => String(value).padStart(length, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

function formatBytes(bytes?: number): string | null {
  if (bytes === undefined || bytes === null || Number.isNaN(bytes)) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDuration(duration?: number): string | null {
  if (duration === undefined) return null;
  return duration < 1000 ? `${Math.round(duration)} ms` : `${(duration / 1000).toFixed(2)} s`;
}

function splitUrl(url: string): { host: string; path: string } {
  const match = /^\w+:\/\/([^/?#]+)(.*)$/.exec(url);
  return match ? { host: match[1], path: match[2] || '/' } : { host: '', path: url };
}

function statusColor(log: NetworkLogEntry): string {
  if (!log.statusCode || log.statusCode >= 500) return COLORS.error;
  if (log.statusCode >= 400) return COLORS.warning;
  return COLORS.accent;
}

function toDisplayText(value: any): string {
  if (typeof value !== 'string') return String(safeStringify(value, 2));
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

const hasValue = (value: any) => value !== undefined && value !== null && value !== '';

export const DebugConsole: React.FC<DebugConsoleProps> = ({ visible, onClose, enabled }) => {
  // Hooks must run unconditionally, so this only gates rendering below.
  const isEnabled = enabled ?? __DEV__;
  const sheetHeight = useWindowDimensions().height * 0.88;

  const [filter, setFilter] = useState<LogFilter>('all');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const translateY = useRef(new Animated.Value(sheetHeight)).current;

  useEffect(() => {
    if (!visible) return;
    // JS driven: with the native driver, iOS moves the sheet back off screen
    // once the opening animation ends.
    translateY.setValue(sheetHeight);
    Animated.spring(translateY, {
      toValue: 0,
      useNativeDriver: false,
      tension: 68,
      friction: 13,
    }).start();
    // Only animate when opening, not when the window is resized
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, translateY]);

  // Drag the top of the sheet down to close it
  const dragResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, gesture) =>
          gesture.dy > 6 && gesture.dy > Math.abs(gesture.dx),
        onPanResponderMove: (_, gesture) => translateY.setValue(Math.max(0, gesture.dy)),
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dy > 120 || gesture.vy > 0.8) {
            Animated.timing(translateY, {
              toValue: sheetHeight,
              duration: 180,
              useNativeDriver: false,
            }).start(() => onClose());
          } else {
            Animated.spring(translateY, { toValue: 0, useNativeDriver: false }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateY, { toValue: 0, useNativeDriver: false }).start();
        },
      }),
    [translateY, sheetHeight, onClose]
  );

  useEffect(() => {
    if (!visible) return;

    const update = () => {
      const search = query.trim().toLowerCase();
      const matching = logger
        .getFilteredLogs(filter)
        .filter(
          log =>
            !search ||
            log.message.toLowerCase().includes(search) ||
            (hasValue(log.data) && String(safeStringify(log.data)).toLowerCase().includes(search))
        );
      setLogs(matching.reverse());
    };

    update();
    return logger.subscribe(update);
  }, [visible, filter, query]);

  const toggle = useCallback((id: string) => {
    setExpandedIds(previous => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  // Copy text and show "Copied" on the button with this key
  const copy = useCallback((key: string, text: string, title: string) => {
    if (copyToClipboard(text)) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(current => (current === key ? null : current)), 1500);
    } else {
      void shareText(text, title);
    }
  }, []);

  // Hide the console, wait until it is off screen, then capture the app
  const captureScreen = () => {
    setCapturing(true);
    setTimeout(() => {
      void takeScreenshot().then(() => setCapturing(false));
    }, 450);
  };

  if (!isEnabled || !visible || capturing) {
    return null;
  }

  const summary = logger.getSummary();
  const counts: Record<LogFilter, number> = {
    all: summary.total,
    network: summary.network,
    errors: summary.error,
    performance: summary.performance,
  };
  const stats = logger.getNetworkStats();

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close debug console"
        />

        <Animated.View style={[styles.sheet, { height: sheetHeight, transform: [{ translateY }] }]}>
          <View {...dragResponder.panHandlers}>
            <View style={styles.handle} />
            <View style={styles.header}>
              <View style={styles.headerText}>
                <Text style={styles.title} accessibilityRole="header">
                  Debug console
                </Text>
                <Text style={styles.subtitle}>
                  {logs.length === 1 ? '1 log' : `${logs.length} logs`}
                </Text>
              </View>
              {hasScreenshotProvider() && (
                <IconButton icon="camera" label="Take screenshot" onPress={captureScreen} />
              )}
              <IconButton
                icon="share"
                label="Export logs"
                disabled={logs.length === 0}
                onPress={() => void shareText(logger.exportLogs(filter), `QA Logs (${filter})`)}
              />
              <IconButton
                icon="trash"
                label="Clear logs"
                disabled={counts.all === 0}
                onPress={() => {
                  logger.clearLogs();
                  setExpandedIds(new Set());
                }}
              />
              <IconButton icon="close" label="Close" onPress={onClose} />
            </View>
          </View>

          <View style={styles.search}>
            <Icon name="search" size={17} color={COLORS.muted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search logs"
              placeholderTextColor={COLORS.muted}
              value={query}
              onChangeText={setQuery}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardAppearance="dark"
            />
            {query.length > 0 && (
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Icon name="close" size={16} color={COLORS.secondary} />
              </Pressable>
            )}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterBar}
            contentContainerStyle={styles.filters}
            keyboardShouldPersistTaps="handled"
          >
            {FILTERS.filter(
              // Speed only appears once something has been timed
              ({ key }) => key !== 'performance' || counts.performance > 0 || key === filter
            ).map(({ key, label, icon, color }) => {
              const active = key === filter;
              return (
                <Pressable
                  key={key}
                  style={({ pressed }) => [
                    styles.filter,
                    active && { backgroundColor: color, borderColor: color },
                    pressed && styles.pressed,
                  ]}
                  onPress={() => setFilter(key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${label}, ${counts[key]}`}
                >
                  <Icon name={icon} size={16} color={active ? COLORS.background : color} />
                  <Text style={[styles.filterText, active && styles.filterTextActive]}>
                    {label}
                  </Text>
                  <Text
                    style={[
                      styles.filterCount,
                      active
                        ? styles.filterCountActive
                        : counts[key] > 0 && { color, backgroundColor: `${color}22` },
                    ]}
                  >
                    {counts[key]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {filter === 'network' && counts.network > 0 && (
            <Text style={styles.stats} numberOfLines={1}>
              {[
                `${stats.failed} failed`,
                stats.average !== undefined && `${formatDuration(stats.average)} average`,
                stats.slowest && `${formatDuration(stats.slowest.duration)} slowest`,
              ]
                .filter(Boolean)
                .join('  ·  ')}
            </Text>
          )}
          {filter === 'network' && counts.network > 0 && (
            <View style={styles.sessionActions}>
              <Action
                icon="archive"
                label="Share HAR"
                onPress={() => void shareText(logger.exportHar(), 'QA session.har')}
              />
              <Action
                icon="terminal"
                label="Copy all as cURL"
                copied={copiedKey === 'session'}
                onPress={() => copy('session', logger.exportCurl(), 'cURL commands')}
              />
            </View>
          )}

          <FlatList
            data={logs}
            keyExtractor={log => log.id}
            renderItem={({ item }) => (
              <LogRow
                log={item}
                expanded={expandedIds.has(item.id)}
                copiedAction={
                  copiedKey?.startsWith(`${item.id}:`) ? copiedKey.slice(item.id.length + 1) : null
                }
                onToggle={toggle}
                onCopy={copy}
              />
            )}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            initialNumToRender={15}
            windowSize={11}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            indicatorStyle="white"
            ListEmptyComponent={
              <View style={styles.empty}>
                <Icon name="inbox" size={32} color={COLORS.muted} />
                <Text style={styles.emptyTitle}>{query ? 'No matching logs' : 'No logs yet'}</Text>
                <Text style={styles.emptyText}>
                  {query ? 'Try a different search.' : 'Logs appear here as you use the app.'}
                </Text>
              </View>
            }
          />
        </Animated.View>
      </View>
    </Modal>
  );
};

interface IconButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}

const IconButton: React.FC<IconButtonProps> = ({ icon, label, onPress, disabled }) => (
  <Pressable
    style={({ pressed }) => [
      styles.iconButton,
      pressed && styles.pressed,
      disabled && styles.disabled,
    ]}
    onPress={onPress}
    disabled={disabled}
    hitSlop={4}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: Boolean(disabled) }}
  >
    <Icon name={icon} size={19} color={COLORS.text} />
  </Pressable>
);

interface ActionProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  copied?: boolean;
}

const Action: React.FC<ActionProps> = ({ icon, label, onPress, copied }) => (
  <Pressable
    style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={copied ? 'Copied' : label}
  >
    <Icon name={copied ? 'check' : icon} size={16} color={copied ? COLORS.accent : COLORS.secondary} />
    <Text style={[styles.actionText, copied && { color: COLORS.accent }]} numberOfLines={1}>
      {copied ? 'Copied' : label}
    </Text>
  </Pressable>
);

interface SmallActionProps {
  icon: IconName;
  /** Icon only when not set */
  label?: string;
  accessibilityLabel: string;
  onPress: () => void;
  copied?: boolean;
}

const SmallAction: React.FC<SmallActionProps> = ({
  icon,
  label,
  accessibilityLabel,
  onPress,
  copied,
}) => (
  <Pressable
    style={({ pressed }) => [styles.smallAction, pressed && styles.pressed]}
    onPress={onPress}
    hitSlop={{ top: 6, bottom: 6, left: 3, right: 3 }}
    accessibilityRole="button"
    accessibilityLabel={copied ? 'Copied' : accessibilityLabel}
  >
    <Icon name={copied ? 'check' : icon} size={16} color={copied ? COLORS.accent : COLORS.secondary} />
    {!!label && (
      <Text style={[styles.smallActionText, copied && { color: COLORS.accent }]}>
        {copied ? 'Copied' : label}
      </Text>
    )}
  </Pressable>
);

interface LogRowProps {
  log: LogEntry;
  expanded: boolean;
  copiedAction: string | null;
  onToggle: (id: string) => void;
  onCopy: (key: string, text: string, title: string) => void;
}

const LogRow = memo<LogRowProps>(({ log, expanded, copiedAction, onToggle, onCopy }) => {
  const network = isNetworkLog(log) ? log : null;
  const level = LEVELS[log.level] || LEVELS[LogLevel.INFO];
  const color = network ? statusColor(network) : level.color;
  const screenshot = log.screenshotUri;
  const url = network && splitUrl(network.url);
  const meta = network
    ? [url?.host, formatDuration(network.duration), formatBytes(network.responseSize)]
    : [isPerformanceLog(log) && formatDuration(log.duration)];

  return (
    <View style={[styles.row, expanded && styles.rowExpanded]}>
      <Pressable
        style={({ pressed }) => [styles.rowHeader, pressed && styles.pressed]}
        onPress={() => onToggle(log.id)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${log.level}, ${log.message}`}
      >
        <View style={styles.rowIcon}>
          <Icon name={level.icon} size={18} color={color} />
        </View>
        <View style={styles.rowBody}>
          {network && url ? (
            <Text style={styles.message} numberOfLines={expanded ? undefined : 1}>
              <Text style={[styles.method, { color: METHOD_COLORS[network.method] || COLORS.secondary }]}>
                {network.method}{' '}
              </Text>
              <Text style={[styles.method, { color }]}>{network.statusCode || 'Failed'} </Text>
              {url.path}
            </Text>
          ) : (
            <Text style={styles.message} numberOfLines={expanded ? undefined : 2}>
              {log.message}
            </Text>
          )}
          <Text style={styles.meta} numberOfLines={1}>
            {[formatTime(log.timestamp), ...meta].filter(Boolean).join('  ·  ')}
          </Text>
        </View>
        <View style={expanded && styles.chevronOpen}>
          <Icon name="chevron" size={16} color={COLORS.muted} />
        </View>
      </Pressable>

      {expanded && (
        <View style={styles.details}>
          {network ? (
            <>
              {!!network.error && <Detail label="Error" value={network.error} isError />}
              <Detail label="URL" value={network.url} />
              <Headers label="Request headers" headers={network.requestHeaders} />
              {hasValue(network.requestBody) && (
                <Detail label="Request body" value={network.requestBody} />
              )}
              <Headers label="Response headers" headers={network.responseHeaders} />
              {hasValue(network.responseBody) && (
                <Detail label="Response body" value={network.responseBody} />
              )}
            </>
          ) : (
            hasValue(log.data) && <Detail label="Data" value={log.data} />
          )}
          {!!screenshot && (
            <Image
              source={{ uri: screenshot }}
              style={styles.screenshot}
              resizeMode="contain"
              accessibilityLabel="Screenshot"
            />
          )}
          {!!log.stackTrace && <Detail label="Stack trace" value={log.stackTrace} isError />}

          <View style={styles.actions}>
            {network && (
              <>
                <SmallAction
                  icon="terminal"
                  label="cURL"
                  accessibilityLabel="Copy as cURL"
                  copied={copiedAction === 'curl'}
                  onPress={() => onCopy(`${log.id}:curl`, buildCurlCommand(network), 'cURL command')}
                />
                <SmallAction
                  icon="code"
                  label="fetch()"
                  accessibilityLabel="Copy as fetch()"
                  copied={copiedAction === 'fetch'}
                  onPress={() =>
                    onCopy(`${log.id}:fetch`, buildFetchSnippet(network), 'fetch() snippet')
                  }
                />
              </>
            )}
            {network && getRawHeaders(network) && (
              <SmallAction
                icon="terminal"
                label="Raw cURL"
                accessibilityLabel="Copy as cURL with real credentials"
                copied={copiedAction === 'raw'}
                onPress={() =>
                  onCopy(
                    `${log.id}:raw`,
                    buildCurlCommand(network, { raw: true }),
                    'cURL command'
                  )
                }
              />
            )}
            <View style={styles.spacer} />
            <SmallAction
              icon="copy"
              accessibilityLabel="Copy log"
              copied={copiedAction === 'log'}
              onPress={() => onCopy(`${log.id}:log`, safeStringify(log, 2), 'QA Log')}
            />
            <SmallAction
              icon="share"
              accessibilityLabel="Share log"
              onPress={() =>
                void (screenshot && canShareScreenshot()
                  ? shareScreenshot(screenshot)
                  : shareText(safeStringify(log, 2), 'QA Log'))
              }
            />
          </View>
        </View>
      )}
    </View>
  );
});

const Headers: React.FC<{ label: string; headers?: Record<string, string> }> = ({
  label,
  headers,
}) => {
  const lines = Object.entries(headers || {}).map(([name, value]) => `${name}: ${value}`);
  return lines.length > 0 ? <Detail label={label} value={lines.join('\n')} /> : null;
};

const Detail: React.FC<{ label: string; value: any; isError?: boolean }> = ({
  label,
  value,
  isError,
}) => {
  const [showAll, setShowAll] = useState(false);
  const text = useMemo(() => toDisplayText(value), [value]);
  const lines = useMemo(() => text.split('\n'), [text]);
  const isLong = lines.length > MAX_LINES;

  return (
    <View style={styles.detail}>
      <Text style={styles.detailLabel}>{label}</Text>
      <View style={styles.code}>
        <Text style={[styles.codeText, isError && { color: COLORS.error }]} selectable>
          {isLong && !showAll ? lines.slice(0, MAX_LINES).join('\n') : text}
        </Text>
        {isLong && (
          <Pressable
            onPress={() => setShowAll(!showAll)}
            hitSlop={8}
            style={styles.showAll}
            accessibilityRole="button"
          >
            <Text style={styles.showAllText}>
              {showAll ? 'Show less' : `Show all ${lines.length} lines`}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.background,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: COLORS.line,
    overflow: 'hidden',
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 5,
    borderRadius: 3,
    marginTop: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 16,
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    letterSpacing: -0.3,
    color: COLORS.text,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 13,
    color: COLORS.muted,
    fontVariant: ['tabular-nums'],
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  pressed: {
    opacity: 0.6,
  },
  disabled: {
    opacity: 0.35,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 44,
    marginHorizontal: 20,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
  },
  searchInput: {
    flex: 1,
    height: 44,
    paddingVertical: 0,
    fontSize: 16,
    color: COLORS.text,
  },
  filterBar: {
    flexGrow: 0,
    flexShrink: 0,
  },
  filters: {
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  stats: {
    marginHorizontal: 20,
    marginBottom: 12,
    fontSize: 13,
    color: COLORS.secondary,
    fontVariant: ['tabular-nums'],
  },
  screenshot: {
    height: 320,
    marginBottom: 14,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
  },
  filter: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 12,
    paddingRight: 7,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.surface,
  },
  filterText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.text,
  },
  filterTextActive: {
    color: COLORS.background,
  },
  filterCount: {
    minWidth: 24,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 12,
    overflow: 'hidden',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
    color: COLORS.muted,
    backgroundColor: COLORS.raised,
  },
  filterCountActive: {
    color: COLORS.background,
    backgroundColor: 'rgba(0, 0, 0, 0.16)',
  },
  sessionActions: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: 20,
    marginBottom: 12,
  },
  list: {
    flex: 1,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.line,
  },
  listContent: {
    paddingBottom: 48,
  },
  row: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.line,
  },
  rowExpanded: {
    backgroundColor: '#101214',
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 13,
  },
  rowIcon: {
    alignSelf: 'flex-start',
    paddingTop: 1,
  },
  rowBody: {
    flex: 1,
  },
  message: {
    fontSize: 15,
    lineHeight: 20,
    color: COLORS.text,
  },
  method: {
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  meta: {
    marginTop: 3,
    fontSize: 12,
    color: COLORS.muted,
    fontVariant: ['tabular-nums'],
  },
  chevronOpen: {
    transform: [{ rotate: '180deg' }],
  },
  details: {
    paddingHorizontal: 20,
    paddingBottom: 18,
  },
  detail: {
    marginBottom: 14,
  },
  detailLabel: {
    marginBottom: 6,
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.secondary,
  },
  code: {
    padding: 12,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
  },
  codeText: {
    fontFamily: MONO,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.text,
  },
  showAll: {
    marginTop: 10,
    alignSelf: 'flex-start',
  },
  showAllText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.accent,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  spacer: {
    flex: 1,
  },
  smallAction: {
    minWidth: 36,
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 9,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
  },
  smallActionText: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.secondary,
  },
  action: {
    flexGrow: 1,
    flexBasis: '40%',
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.surface,
  },
  actionText: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.text,
  },
  empty: {
    alignItems: 'center',
    paddingTop: 88,
    paddingHorizontal: 40,
  },
  emptyTitle: {
    marginTop: 14,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.text,
  },
  emptyText: {
    marginTop: 4,
    fontSize: 14,
    color: COLORS.muted,
    textAlign: 'center',
  },
});
