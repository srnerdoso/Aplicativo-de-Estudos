use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tokio::sync::Notify;

const MAX_EARLY_CANCELLED_ENTRIES: usize = 256;

#[derive(Debug, Default)]
pub struct CancelToken {
    cancelled: AtomicBool,
    notify: Notify,
}

impl CancelToken {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel(&self) {
        if !self.cancelled.swap(true, Ordering::SeqCst) {
            self.notify.notify_waiters();
        }
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst)
    }

    pub async fn cancelled(&self) {
        loop {
            // Register notified future before checking flag to avoid lost wakeups.
            let notified = self.notify.notified();
            if self.is_cancelled() {
                return;
            }
            notified.await;
        }
    }
}

#[derive(Default)]
struct RegistryState {
    active: HashMap<String, Arc<CancelToken>>,
    early_cancelled: VecDeque<String>,
}

#[derive(Clone, Default)]
pub struct AiCancellationRegistry {
    state: Arc<Mutex<RegistryState>>,
}

pub struct CancellationGuard {
    request_id: String,
    state: Arc<Mutex<RegistryState>>,
}

impl Drop for CancellationGuard {
    fn drop(&mut self) {
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        guard.active.remove(&self.request_id);
    }
}

impl AiCancellationRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&self, request_id: &str) -> (Arc<CancelToken>, CancellationGuard) {
        let token = Arc::new(CancelToken::new());
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());

        if let Some(pos) = guard
            .early_cancelled
            .iter()
            .position(|id| id == request_id)
        {
            guard.early_cancelled.remove(pos);
            token.cancel();
        }

        guard.active.insert(request_id.to_string(), Arc::clone(&token));

        let cleanup = CancellationGuard {
            request_id: request_id.to_string(),
            state: Arc::clone(&self.state),
        };

        (token, cleanup)
    }

    pub fn cancel(&self, request_id: &str) -> bool {
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(token) = guard.active.get(request_id) {
            token.cancel();
            return true;
        }

        if !guard.early_cancelled.iter().any(|id| id == request_id) {
            if guard.early_cancelled.len() >= MAX_EARLY_CANCELLED_ENTRIES {
                guard.early_cancelled.pop_front();
            }
            guard.early_cancelled.push_back(request_id.to_string());
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancel_active_request_signals_token_and_guard_cleans_up() {
        let registry = AiCancellationRegistry::new();
        let (token, guard) = registry.register("req-1");
        assert!(!token.is_cancelled());

        assert!(registry.cancel("req-1"));
        assert!(token.is_cancelled());

        drop(guard);
        assert!(!registry.cancel("req-1"));
    }

    #[test]
    fn early_cancel_before_register_marks_token_immediately_cancelled() {
        let registry = AiCancellationRegistry::new();
        assert!(!registry.cancel("req-early"));

        let (token, _guard) = registry.register("req-early");
        assert!(token.is_cancelled());
    }
}
