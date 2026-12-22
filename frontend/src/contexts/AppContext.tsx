import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  API_BASE_URL,
  api,
  getStoredToken,
  getStoredWorkspaceId,
  setStoredToken,
  setStoredWorkspaceId,
} from '../services/api';
import type { LiveEvent, Project, User, Workspace } from '../types';

type Theme = 'dark' | 'light';
export type StreamStatus = 'connected' | 'connecting' | 'disconnected';

interface AppContextValue {
  user: User | null;
  workspace: Workspace | null;
  workspaces: Workspace[];
  projects: Project[];
  selectedProjectId: string;
  setSelectedProjectId: (id: string) => void;
  loadingAuth: boolean;
  theme: Theme;
  toggleTheme: () => void;
  streamStatus: StreamStatus;
  liveEvents: LiveEvent[];
  lastEventSeq: number;
  lastSyncedAt: string | null;
  clearLiveEvents: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string, workspaceName?: string) => Promise<void>;
  logout: () => void;
  switchWorkspace: (workspaceId: string) => Promise<void>;
  refreshProjects: () => Promise<Project[]>;
  refreshWorkspaces: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [loadingAuth, setLoadingAuth] = useState<boolean>(true);
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('agenttrace_theme_v2');
    return saved === 'light' ? 'light' : 'dark';
  });
  const [streamStatus, setStreamStatus] = useState<StreamStatus>('disconnected');
  const [liveEvents, setLiveEvents] = useState<LiveEvent[]>([]);
  const [lastEventSeq, setLastEventSeq] = useState<number>(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('agenttrace_theme_v2', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const refreshProjects = useCallback(async (): Promise<Project[]> => {
    const token = getStoredToken();
    if (!token) return [];
    const list = await api.listProjects();
    setProjects(list);
    setSelectedProjectId((curr) => {
      if (curr && list.some((p) => p.id === curr)) return curr;
      return '';
    });
    return list;
  }, []);

  const refreshWorkspaces = useCallback(async () => {
    const token = getStoredToken();
    if (!token) return;
    const list = await api.listWorkspaces();
    setWorkspaces(list);
  }, []);

  const hydrateSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setLoadingAuth(false);
      return;
    }
    try {
      const me = await api.me();
      setUser(me.user);
      setWorkspace(me.active_workspace);
      setWorkspaces(me.workspaces);
      setStoredWorkspaceId(me.active_workspace.id);
      const list = await api.listProjects();
      setProjects(list);
    } catch {
      setStoredToken(null);
      setStoredWorkspaceId(null);
      setUser(null);
      setWorkspace(null);
      setWorkspaces([]);
      setProjects([]);
    } finally {
      setLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    void hydrateSession();
  }, [hydrateSession]);

  // Connect Server-Sent Events stream using single-use stream ticket (no JWT in URL!)
  useEffect(() => {
    if (!user || !workspace) {
      setStreamStatus('disconnected');
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      return;
    }
    const token = getStoredToken();
    if (!token || typeof EventSource === 'undefined') {
      setStreamStatus('disconnected');
      return;
    }

    let cancelled = false;
    let es: EventSource | null = null;
    setStreamStatus('connecting');

    void (async () => {
      try {
        const ticketRes = await api.issueStreamTicket();
        if (cancelled) return;
        const url = `${API_BASE_URL}/api/v1/live/stream?ticket=${encodeURIComponent(ticketRes.ticket)}&since_seq=${lastEventSeq}`;
        es = new EventSource(url);
        eventSourceRef.current = es;

        const handleConnected = () => {
          setStreamStatus('connected');
          setLastSyncedAt(new Date().toISOString());
        };
        const handleTraceEvent = (e: MessageEvent) => {
          try {
            const parsed = JSON.parse(e.data) as LiveEvent & { seq?: number };
            if (typeof parsed.seq === 'number' && parsed.seq > 0) {
              setLastEventSeq((prev) => Math.max(prev, parsed.seq || 0));
            }
            setLastSyncedAt(new Date().toISOString());
            setLiveEvents((prev) => [parsed, ...prev].slice(0, 100));
          } catch {
            // Ignore malformed event payloads
          }
        };

        es.onopen = handleConnected;
        es.addEventListener('connected', handleConnected);
        es.addEventListener('trace.ingested', handleTraceEvent as EventListener);
        es.addEventListener('trace.failed', handleTraceEvent as EventListener);
        es.addEventListener('trace.completed', handleTraceEvent as EventListener);
        es.addEventListener('tape.recorded', handleTraceEvent as EventListener);
        es.addEventListener('alert.triggered', handleTraceEvent as EventListener);
        es.addEventListener('prediction.generated', handleTraceEvent as EventListener);
        es.addEventListener('plugin.status_changed', handleTraceEvent as EventListener);
        es.addEventListener('annotation.created', handleTraceEvent as EventListener);
        es.onerror = () => setStreamStatus('disconnected');
      } catch {
        if (!cancelled) setStreamStatus('disconnected');
      }
    })();

    return () => {
      cancelled = true;
      if (es) es.close();
      eventSourceRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, workspace]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login({ email, password });
    setStoredToken(res.access_token);
    setStoredWorkspaceId(res.workspace.id);
    setUser(res.user);
    setWorkspace(res.workspace);
    setWorkspaces(res.workspaces);
    const list = await api.listProjects();
    setProjects(list);
    setSelectedProjectId('');
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string, workspaceName?: string) => {
      const res = await api.register({ name, email, password, workspace_name: workspaceName });
      setStoredToken(res.access_token);
      setStoredWorkspaceId(res.workspace.id);
      setUser(res.user);
      setWorkspace(res.workspace);
      setWorkspaces(res.workspaces);
      const list = await api.listProjects();
      setProjects(list);
      setSelectedProjectId('');
    },
    [],
  );

  const logout = useCallback(() => {
    setStoredToken(null);
    setStoredWorkspaceId(null);
    setUser(null);
    setWorkspace(null);
    setWorkspaces([]);
    setProjects([]);
    setSelectedProjectId('');
    setLiveEvents([]);
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    setStreamStatus('disconnected');
  }, []);

  const switchWorkspace = useCallback(async (workspaceId: string) => {
    if (workspaceId === getStoredWorkspaceId()) return;
    setStoredWorkspaceId(workspaceId);
    setLiveEvents([]);
    setSelectedProjectId('');
    const me = await api.me();
    setWorkspace(me.active_workspace);
    setWorkspaces(me.workspaces);
    const list = await api.listProjects();
    setProjects(list);
  }, []);

  const clearLiveEvents = useCallback(() => setLiveEvents([]), []);

  return (
    <AppContext.Provider
      value={{
        user,
        workspace,
        workspaces,
        projects,
        selectedProjectId,
        setSelectedProjectId,
        loadingAuth,
        theme,
        toggleTheme,
        streamStatus,
        liveEvents,
        lastEventSeq,
        lastSyncedAt,
        clearLiveEvents,
        login,
        register,
        logout,
        switchWorkspace,
        refreshProjects,
        refreshWorkspaces,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
