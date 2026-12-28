import React, { useState, useEffect } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import axios from 'axios';
import { captureScreen } from 'react-native-view-shot';
import {
  logger,
  setupNetworkLogger,
  setupConsoleLogger,
  setupErrorHandlers,
  setScreenshotProvider,
  measure,
  useScreenTimer,
  DebugButton,
  DebugConsole,
} from 'react-native-qa-logger';
// Internal icon component, reused here so the example matches the console
import { Icon } from '../src/Icon';
import type { IconName } from '../src/icons';

// Create axios instance
const apiClient = axios.create({
  baseURL: 'https://jsonplaceholder.typicode.com',
  timeout: 10000,
});

// Setup universal network logging
setupNetworkLogger({
  sensitiveHeaders: ['authorization', 'api-key'],
  maxBodyLength: 5000,
  // Adds "Raw cURL" to requests that carry credentials
  allowRawCopy: true,
});

// Adds a screenshot button to the debug console
setScreenshotProvider({
  capture: () => captureScreen({ format: 'jpg', quality: 0.8 }),
});

// Show console.log/info/warn/error in the debug console
setupConsoleLogger();

// Setup error handlers (captures JS errors and logs them to the debug console)
setupErrorHandlers();

const COLORS = {
  background: '#0B0C0E',
  surface: '#15171A',
  line: 'rgba(255, 255, 255, 0.08)',
  text: '#F2F3F5',
  muted: '#8A919B',
  teal: '#00D4AA',
  violet: '#9B8CFF',
  amber: '#F5B547',
  coral: '#FF6B6B',
};

interface Item {
  title: string;
  detail: string;
  icon: IconName;
  color: string;
  /** Returns a short result to show on the row */
  run: () => string | Promise<string>;
}

const SECTIONS: Array<{ title: string; items: Item[] }> = [
  {
    title: 'Requests',
    items: [
      {
        title: 'Get users',
        detail: 'Axios  ·  GET /users',
        icon: 'archive',
        color: COLORS.teal,
        run: async () => {
          const response = await apiClient.get('/users', {
            headers: { Authorization: 'Bearer example-token' },
          });
          logger.info(`Fetched ${response.data.length} users`, { count: response.data.length });
          return String(response.status);
        },
      },
      {
        title: 'Get a todo',
        detail: 'fetch  ·  GET /todos/1',
        icon: 'archive',
        color: COLORS.teal,
        run: async () => {
          const response = await fetch('https://jsonplaceholder.typicode.com/todos/1?source=fetch');
          console.log('Todo loaded:', await response.json());
          return String(response.status);
        },
      },
      {
        title: 'Create a post',
        detail: 'Axios  ·  POST /posts',
        icon: 'share',
        color: COLORS.violet,
        run: async () => {
          const response = await apiClient.post('/posts', {
            title: 'Test post',
            body: 'Sent from the QA Logger example',
            userId: 1,
          });
          return String(response.status);
        },
      },
      {
        title: 'Request a missing page',
        detail: 'Axios  ·  returns 404',
        icon: 'warning',
        color: COLORS.amber,
        run: async () => {
          const response = await apiClient.get('/missing', { validateStatus: () => true });
          return String(response.status);
        },
      },
    ],
  },
  {
    title: 'Logs',
    items: [
      {
        title: 'Log info',
        detail: 'logger.info()',
        icon: 'info',
        color: COLORS.violet,
        run: () => {
          logger.info('Opened the cart', { items: 3, total: 42.5 });
          return 'Logged';
        },
      },
      {
        title: 'Log a warning',
        detail: 'console.warn()',
        icon: 'warning',
        color: COLORS.amber,
        run: () => {
          console.warn('Slow response', { duration: 4800 });
          return 'Logged';
        },
      },
      {
        title: 'Time a task',
        detail: 'measure()',
        icon: 'timer',
        color: COLORS.amber,
        run: async () => {
          await measure('Sort 100k numbers', async () =>
            Array.from({ length: 100000 }, Math.random).sort()
          );
          return 'Timed';
        },
      },
    ],
  },
  {
    title: 'Errors',
    items: [
      {
        title: 'Throw an error',
        detail: 'Uncaught JavaScript error',
        icon: 'error',
        color: COLORS.coral,
        run: () => {
          setTimeout(() => {
            throw new Error('Test error from the example');
          }, 0);
          return 'Thrown';
        },
      },
      {
        title: 'Reject a promise',
        detail: 'Unhandled promise rejection',
        icon: 'error',
        color: COLORS.coral,
        run: () => {
          Promise.reject(new Error('Payment session expired'));
          return 'Rejected';
        },
      },
    ],
  },
];

const Row: React.FC<{ item: Item; first: boolean }> = ({ item, first }) => {
  const [result, setResult] = useState('');
  const [loading, setLoading] = useState(false);

  const handlePress = async () => {
    setLoading(true);
    try {
      setResult(await item.run());
    } catch (error) {
      logger.error(`${item.title} failed`, error);
      setResult('Failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Pressable
      style={({ pressed }) => [styles.row, !first && styles.rowLine, pressed && styles.pressed]}
      onPress={handlePress}
      disabled={loading}
      accessibilityRole="button"
      accessibilityLabel={item.title}
    >
      <View style={[styles.rowIcon, { backgroundColor: `${item.color}1F` }]}>
        <Icon name={item.icon} size={19} color={item.color} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{item.title}</Text>
        <Text style={styles.rowDetail}>{item.detail}</Text>
      </View>
      {loading ? (
        <ActivityIndicator size="small" color={item.color} />
      ) : (
        <Text style={[styles.result, { color: item.color }]}>{result}</Text>
      )}
    </Pressable>
  );
};

const App: React.FC = () => {
  const [consoleVisible, setConsoleVisible] = useState(false);
  useScreenTimer('Home');

  useEffect(() => {
    logger.info('App started');
  }, []);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>QA Logger</Text>
        <Text style={styles.subtitle}>
          Run anything below, then open the console with the floating button.
        </Text>

        {SECTIONS.map(section => (
          <View key={section.title} style={styles.section}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <View style={styles.group}>
              {section.items.map((item, index) => (
                <Row key={item.title} item={item} first={index === 0} />
              ))}
            </View>
          </View>
        ))}
      </ScrollView>

      <DebugButton onPress={() => setConsoleVisible(true)} />
      <DebugConsole visible={consoleVisible} onClose={() => setConsoleVisible(false)} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    paddingTop: 76,
    paddingHorizontal: 20,
    // Lets the last row scroll clear of the floating button
    paddingBottom: 200,
  },
  title: {
    fontSize: 32,
    fontWeight: '700',
    letterSpacing: -0.6,
    color: COLORS.text,
  },
  subtitle: {
    marginTop: 6,
    fontSize: 15,
    lineHeight: 21,
    color: COLORS.muted,
  },
  section: {
    marginTop: 26,
  },
  sectionTitle: {
    marginBottom: 10,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.muted,
  },
  group: {
    overflow: 'hidden',
    borderRadius: 18,
    backgroundColor: COLORS.surface,
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  rowLine: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.line,
  },
  pressed: {
    opacity: 0.6,
  },
  rowIcon: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
  },
  rowText: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '500',
    color: COLORS.text,
  },
  rowDetail: {
    marginTop: 2,
    fontSize: 13,
    color: COLORS.muted,
  },
  result: {
    fontSize: 14,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});

export default App;
