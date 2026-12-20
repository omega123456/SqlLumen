use std::collections::HashMap;
use std::fmt;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use super::preview::{DescribedText, ResultFormat, RetainedText, describe};
use super::{
    CHAT_LIMIT_BYTES, Completeness, RESPONSE_LIMIT_BYTES, RecordedResult, ResultReference,
    ResultSource, RetainedForm,
};

const APPLICATION_DIRECTORY: &str = "sqllumen";
const ASSISTANT_DIRECTORY: &str = "assistant";
const INSTANCE_PREFIX: &str = "inst-";
const STARTING_INSTANCE_PREFIX: &str = "init-";
const LEASE_FILE_NAME: &str = "lease";
const CHAT_PREFIX: &str = "chat-";
const RESULT_EXTENSION: &str = "txt";
const STAGED_EXTENSION: &str = "part";
const LINE_FEED: u8 = b'\n';
const STORAGE_FULL_MESSAGE: &str = "The chat's private result storage is full. Earlier results were kept; this result was not stored.";
const CHAT_CLOSED_MESSAGE: &str = "The chat was closed before this result could be stored.";
const WRITE_FAILED_MESSAGE: &str = "The result could not be written to private temporary storage.";
const TRUNCATED_MESSAGE: &str =
    "Only the beginning of this result was kept because it exceeded the storage limit.";

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum StorageError {
    UnsafeDirectory(String),
    Io(String),
}

impl fmt::Display for StorageError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnsafeDirectory(reason) => write!(formatter, "unsafe result directory: {reason}"),
            Self::Io(reason) => write!(formatter, "result storage failed: {reason}"),
        }
    }
}

pub(super) fn io_error(error: io::Error) -> StorageError {
    StorageError::Io(error.kind().to_string())
}

pub fn longest_utf8_prefix(text: &str, max_bytes: usize) -> &str {
    if text.len() <= max_bytes {
        return text;
    }
    let mut boundary = max_bytes;
    while !text.is_char_boundary(boundary) {
        boundary -= 1;
    }
    &text[..boundary]
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct CleanupReport {
    pub removed: usize,
    pub live: usize,
    pub unverified: usize,
}

pub struct ResultRoot {
    assistant_directory: PathBuf,
    instance_directory: PathBuf,
    owner: platform::Owner,
    lease: Option<File>,
}

impl ResultRoot {
    pub fn open(base_directory: &Path) -> Result<Self, StorageError> {
        let owner = platform::current_owner(base_directory)?;
        let application_directory = base_directory.join(APPLICATION_DIRECTORY);
        ensure_private_directory(&application_directory, &owner)?;
        let assistant_directory = application_directory.join(ASSISTANT_DIRECTORY);
        ensure_private_directory(&assistant_directory, &owner)?;
        let token = uuid::Uuid::new_v4().simple().to_string();
        let instance_directory = assistant_directory.join(format!("{INSTANCE_PREFIX}{token}"));
        platform::create_private_directory(&instance_directory, &owner).map_err(io_error)?;
        let lease = acquire_new_lease(&instance_directory)?;
        Ok(Self {
            assistant_directory,
            instance_directory,
            owner,
            lease: Some(lease),
        })
    }

    pub fn instance_directory(&self) -> &Path {
        &self.instance_directory
    }

    pub fn cleanup_abandoned(&self) -> CleanupReport {
        let Ok(entries) = fs::read_dir(&self.assistant_directory) else {
            tracing::warn!("assistant result cleanup could not list the private result root");
            return CleanupReport::default();
        };
        let mut report = CleanupReport::default();
        let candidates = entries
            .flatten()
            .map(|entry| entry.path())
            .filter(|candidate| self.is_cleanup_candidate(candidate));
        for candidate in candidates {
            record_reclaim(&mut report, try_reclaim_instance(&candidate, &self.owner));
        }
        report
    }

    fn is_cleanup_candidate(&self, candidate: &Path) -> bool {
        let Some(name) = candidate.file_name().and_then(|name| name.to_str()) else {
            return false;
        };
        let has_instance_prefix =
            name.starts_with(INSTANCE_PREFIX) || name.starts_with(STARTING_INSTANCE_PREFIX);
        has_instance_prefix && candidate != self.instance_directory
    }

    pub fn create_chat_store(&self) -> Result<Arc<ChatStore>, StorageError> {
        let name = format!("{CHAT_PREFIX}{}", uuid::Uuid::new_v4().simple());
        let directory = self.instance_directory.join(name);
        platform::create_private_directory(&directory, &self.owner).map_err(io_error)?;
        Ok(Arc::new(ChatStore::new(directory)))
    }
}

impl Drop for ResultRoot {
    fn drop(&mut self) {
        drop(self.lease.take());
        if let Err(error) = fs::remove_dir_all(&self.instance_directory) {
            tracing::debug!(error = %error.kind(), "assistant result instance directory was not removed");
        }
    }
}

fn acquire_new_lease(directory: &Path) -> Result<File, StorageError> {
    let lease_path = directory.join(LEASE_FILE_NAME);
    let lease = platform::private_file_options()
        .read(true)
        .write(true)
        .create_new(true)
        .open(lease_path)
        .map_err(io_error)?;
    lease
        .try_lock()
        .map_err(|_| StorageError::Io("the instance lease could not be locked".to_string()))?;
    Ok(lease)
}

fn ensure_private_directory(directory: &Path, owner: &platform::Owner) -> Result<(), StorageError> {
    match platform::create_private_directory(directory, owner) {
        Ok(()) => return Ok(()),
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(io_error(error)),
    }
    #[cfg(unix)]
    if directory.ends_with(APPLICATION_DIRECTORY) {
        platform::restrict_legacy_application_directory(directory, owner)?;
    }
    platform::verify_private_directory(directory, owner)
}

enum ReclaimOutcome {
    Removed,
    Live,
    Unverified,
}

fn record_reclaim(report: &mut CleanupReport, outcome: ReclaimOutcome) {
    match outcome {
        ReclaimOutcome::Removed => report.removed += 1,
        ReclaimOutcome::Live => report.live += 1,
        ReclaimOutcome::Unverified => report.unverified += 1,
    }
}

fn try_reclaim_instance(candidate: &Path, owner: &platform::Owner) -> ReclaimOutcome {
    if platform::verify_private_directory(candidate, owner).is_err() {
        return ReclaimOutcome::Unverified;
    }
    let lease_path = candidate.join(LEASE_FILE_NAME);
    if !is_regular_file(&lease_path) {
        return ReclaimOutcome::Unverified;
    }
    let Ok(lease) = OpenOptions::new().read(true).write(true).open(&lease_path) else {
        return ReclaimOutcome::Unverified;
    };
    match lease.try_lock() {
        Ok(()) => {}
        Err(fs::TryLockError::WouldBlock) => return ReclaimOutcome::Live,
        Err(fs::TryLockError::Error(_)) => return ReclaimOutcome::Unverified,
    }
    drop(lease);
    remove_reclaimed_instance(candidate)
}

fn remove_reclaimed_instance(candidate: &Path) -> ReclaimOutcome {
    if let Err(error) = fs::remove_dir_all(candidate) {
        tracing::warn!(error = %error.kind(), "failed to remove an abandoned assistant result directory");
        return ReclaimOutcome::Unverified;
    }
    ReclaimOutcome::Removed
}

fn is_regular_file(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|metadata| metadata.file_type().is_file())
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StoredEntry {
    pub reference: ResultReference,
    pub source: ResultSource,
    pub file_name: String,
    pub retained_bytes: u64,
    pub observed_bytes: Option<u64>,
    pub completeness: Completeness,
    pub truncated: bool,
    pub line_count: u64,
    pub format: ResultFormat,
}

#[derive(Default)]
struct ChatStoreState {
    closed: bool,
    published_bytes: u64,
    reserved_bytes: u64,
    entries: HashMap<ResultReference, StoredEntry>,
}

impl ChatStoreState {
    fn remaining_bytes(&self) -> u64 {
        CHAT_LIMIT_BYTES.saturating_sub(self.published_bytes + self.reserved_bytes)
    }
}

pub struct ChatStore {
    directory: PathBuf,
    state: Mutex<ChatStoreState>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reservation {
    Granted(u64),
    Closed,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EntryAccess {
    Ready { entry: StoredEntry, path: PathBuf },
    Unknown,
    Unavailable,
}

struct Publication {
    reference: ResultReference,
    entry: StoredEntry,
    reserved_bytes: u64,
}

impl ChatStore {
    fn new(directory: PathBuf) -> Self {
        Self {
            directory,
            state: Mutex::new(ChatStoreState::default()),
        }
    }

    pub fn directory(&self) -> &Path {
        &self.directory
    }

    fn lock(&self) -> MutexGuard<'_, ChatStoreState> {
        self.state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    pub fn used_bytes(&self) -> u64 {
        let state = self.lock();
        state.published_bytes + state.reserved_bytes
    }

    pub fn is_closed(&self) -> bool {
        self.lock().closed
    }

    pub fn reserve(&self, requested: u64) -> Reservation {
        let mut state = self.lock();
        if state.closed {
            return Reservation::Closed;
        }
        let granted = requested.min(state.remaining_bytes());
        state.reserved_bytes += granted;
        Reservation::Granted(granted)
    }

    pub fn release(&self, bytes: u64) {
        let mut state = self.lock();
        state.reserved_bytes = state.reserved_bytes.saturating_sub(bytes);
    }

    fn publish(&self, publication: Publication, staged_path: &Path) -> bool {
        let mut state = self.lock();
        state.reserved_bytes = state
            .reserved_bytes
            .saturating_sub(publication.reserved_bytes);
        if state.closed {
            return false;
        }
        let final_path = self.directory.join(&publication.entry.file_name);
        if fs::rename(staged_path, final_path).is_err() {
            return false;
        }
        state.published_bytes += publication.entry.retained_bytes;
        state
            .entries
            .insert(publication.reference, publication.entry);
        true
    }

    pub fn access(&self, reference: &ResultReference) -> EntryAccess {
        let state = self.lock();
        if state.closed {
            return EntryAccess::Unavailable;
        }
        let Some(entry) = state.entries.get(reference) else {
            return EntryAccess::Unknown;
        };
        let path = self.directory.join(&entry.file_name);
        if !is_regular_file(&path) {
            return EntryAccess::Unavailable;
        }
        EntryAccess::Ready {
            entry: entry.clone(),
            path,
        }
    }

    pub fn entries(&self) -> Vec<StoredEntry> {
        let state = self.lock();
        let mut entries: Vec<StoredEntry> = state.entries.values().cloned().collect();
        entries.sort_by(|left, right| left.file_name.cmp(&right.file_name));
        entries
    }

    pub fn close(&self) {
        {
            let mut state = self.lock();
            state.closed = true;
            state.entries.clear();
            state.published_bytes = 0;
        }
        if let Err(error) = fs::remove_dir_all(&self.directory) {
            tracing::debug!(error = %error.kind(), "chat result directory was not removed on close");
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum WriteStop {
    ResponseLimit,
    ChatLimit,
    Closed,
    Failed,
}

struct StagedFile {
    store: Arc<ChatStore>,
    file: File,
    path: PathBuf,
}

struct FinishedWrite {
    completeness: Completeness,
    truncated: bool,
    described: DescribedText,
}

pub struct StagedWrite {
    source: ResultSource,
    staged: Option<StagedFile>,
    reference: ResultReference,
    observed_bytes: u64,
    written_bytes: u64,
    newline_count: u64,
    ends_with_newline: bool,
    stop: Option<WriteStop>,
    unavailable_message: Option<&'static str>,
}

impl StagedWrite {
    pub(super) fn begin(store: Arc<ChatStore>, source: ResultSource) -> Self {
        let reference = ResultReference::generate();
        let staged_name = format!("{}.{STAGED_EXTENSION}", reference.as_str());
        let path = store.directory.join(staged_name);
        let opened = platform::private_file_options()
            .write(true)
            .create_new(true)
            .open(&path);
        let mut write = Self::empty(source, reference);
        match opened {
            Ok(file) => write.staged = Some(StagedFile { store, file, path }),
            Err(error) => {
                tracing::warn!(error = %error.kind(), "failed to create a staged assistant result file");
                write.unavailable_message = Some(WRITE_FAILED_MESSAGE);
                write.stop = Some(stop_for_unopened_store(&store));
            }
        }
        write
    }

    pub(super) fn unavailable(source: ResultSource, message: &'static str) -> Self {
        let mut write = Self::empty(source, ResultReference::generate());
        write.unavailable_message = Some(message);
        write.stop = Some(WriteStop::Failed);
        write
    }

    fn empty(source: ResultSource, reference: ResultReference) -> Self {
        Self {
            source,
            staged: None,
            reference,
            observed_bytes: 0,
            written_bytes: 0,
            newline_count: 0,
            ends_with_newline: false,
            stop: None,
            unavailable_message: None,
        }
    }

    pub fn reference(&self) -> &ResultReference {
        &self.reference
    }

    pub fn written_bytes(&self) -> u64 {
        self.written_bytes
    }

    pub fn append(&mut self, chunk: &str) {
        self.observed_bytes += u64::try_from(chunk.len()).unwrap_or(u64::MAX);
        if self.stop.is_some() || chunk.is_empty() {
            return;
        }
        let Some(staged) = &self.staged else {
            return;
        };
        let response_room = RESPONSE_LIMIT_BYTES.saturating_sub(self.written_bytes);
        let wanted = u64::try_from(chunk.len())
            .unwrap_or(u64::MAX)
            .min(response_room);
        let granted = match staged.store.reserve(wanted) {
            Reservation::Granted(bytes) => bytes,
            Reservation::Closed => {
                self.stop = Some(WriteStop::Closed);
                return;
            }
        };
        let kept = self.write_prefix(chunk, granted);
        if kept >= chunk.len() {
            return;
        }
        self.stop = Some(self.limit_reason(response_room, granted));
    }

    fn limit_reason(&self, response_room: u64, granted: u64) -> WriteStop {
        let failed = self.stop == Some(WriteStop::Failed);
        if failed {
            return WriteStop::Failed;
        }
        if granted >= response_room {
            return WriteStop::ResponseLimit;
        }
        WriteStop::ChatLimit
    }

    fn write_prefix(&mut self, chunk: &str, granted: u64) -> usize {
        let granted_bytes = usize::try_from(granted).unwrap_or(usize::MAX);
        let prefix = longest_utf8_prefix(chunk, granted_bytes);
        let Some(staged) = &mut self.staged else {
            return 0;
        };
        let unused = granted - u64::try_from(prefix.len()).unwrap_or(granted);
        staged.store.release(unused);
        if let Err(error) = staged.file.write_all(prefix.as_bytes()) {
            tracing::warn!(error = %error.kind(), "failed to write a staged assistant result");
            staged
                .store
                .release(u64::try_from(prefix.len()).unwrap_or(u64::MAX));
            self.stop = Some(WriteStop::Failed);
            return 0;
        }
        self.record_written(prefix);
        prefix.len()
    }

    fn record_written(&mut self, prefix: &str) {
        self.written_bytes += u64::try_from(prefix.len()).unwrap_or(u64::MAX);
        let newlines = prefix.bytes().filter(|byte| *byte == LINE_FEED).count();
        self.newline_count += u64::try_from(newlines).unwrap_or(u64::MAX);
        if !prefix.is_empty() {
            self.ends_with_newline = prefix.ends_with('\n');
        }
    }

    fn line_count(&self) -> u64 {
        if self.written_bytes == 0 {
            return 0;
        }
        let partial_last_line = u64::from(!self.ends_with_newline);
        self.newline_count + partial_last_line
    }

    pub fn finish(mut self, completeness: Completeness) -> RecordedResult {
        let Some(staged) = self.staged.take() else {
            return self.not_kept_result(RetainedForm::Unavailable);
        };
        let stopped_without_data = self.written_bytes == 0 && self.observed_bytes > 0;
        let failed = self.stop == Some(WriteStop::Failed);
        if failed || stopped_without_data {
            return self.discard(staged);
        }
        let StagedFile { store, file, path } = staged;
        drop(file);
        let finished = self.finished(completeness, &path);
        let publication = Publication {
            reference: self.reference.clone(),
            entry: self.stored_entry(&finished),
            reserved_bytes: self.written_bytes,
        };
        let published = store.publish(publication, &path);
        if !published {
            remove_staged_file(&path);
            return self.not_kept_result(RetainedForm::Unavailable);
        }
        self.stored_result(finished)
    }

    fn finished(&self, completeness: Completeness, path: &Path) -> FinishedWrite {
        let truncated = self.stop.is_some();
        let described = describe(&RetainedText {
            path,
            retained_bytes: self.written_bytes,
            line_count: self.line_count(),
            truncated,
        });
        FinishedWrite {
            completeness,
            truncated,
            described,
        }
    }

    fn discard(&mut self, staged: StagedFile) -> RecordedResult {
        let StagedFile { store, file, path } = staged;
        drop(file);
        store.release(self.written_bytes);
        remove_staged_file(&path);
        let form = match self.stop {
            Some(WriteStop::ChatLimit) => RetainedForm::StorageFull,
            _ => RetainedForm::Unavailable,
        };
        self.not_kept_result(form)
    }

    fn stored_entry(&self, finished: &FinishedWrite) -> StoredEntry {
        StoredEntry {
            reference: self.reference.clone(),
            source: self.source.clone(),
            file_name: format!("{}.{RESULT_EXTENSION}", self.reference.as_str()),
            retained_bytes: self.written_bytes,
            observed_bytes: self.known_observed_bytes(finished.completeness),
            completeness: effective_completeness(finished.completeness, finished.truncated),
            truncated: finished.truncated,
            line_count: self.line_count(),
            format: finished.described.format,
        }
    }

    fn known_observed_bytes(&self, completeness: Completeness) -> Option<u64> {
        let fully_observed = completeness == Completeness::Complete;
        fully_observed.then_some(self.observed_bytes)
    }

    fn stored_result(&self, finished: FinishedWrite) -> RecordedResult {
        RecordedResult {
            source: self.source.clone(),
            form: RetainedForm::Stored,
            reference: Some(self.reference.clone()),
            inline_text: None,
            preview: finished.described.preview,
            observed_bytes: self.known_observed_bytes(finished.completeness),
            retained_bytes: self.written_bytes,
            completeness: effective_completeness(finished.completeness, finished.truncated),
            truncated: finished.truncated,
            message: finished.truncated.then(|| TRUNCATED_MESSAGE.to_string()),
        }
    }

    fn not_kept_result(&self, form: RetainedForm) -> RecordedResult {
        RecordedResult {
            source: self.source.clone(),
            form,
            reference: None,
            inline_text: None,
            preview: String::new(),
            observed_bytes: Some(self.observed_bytes),
            retained_bytes: 0,
            completeness: Completeness::Incomplete,
            truncated: self.observed_bytes > 0,
            message: Some(self.not_kept_message(form).to_string()),
        }
    }

    fn not_kept_message(&self, form: RetainedForm) -> &'static str {
        if form == RetainedForm::StorageFull {
            return STORAGE_FULL_MESSAGE;
        }
        if self.stop == Some(WriteStop::Closed) {
            return CHAT_CLOSED_MESSAGE;
        }
        self.unavailable_message.unwrap_or(CHAT_CLOSED_MESSAGE)
    }
}

impl Drop for StagedWrite {
    fn drop(&mut self) {
        let Some(staged) = self.staged.take() else {
            return;
        };
        let StagedFile { store, file, path } = staged;
        drop(file);
        store.release(self.written_bytes);
        remove_staged_file(&path);
    }
}

fn stop_for_unopened_store(store: &ChatStore) -> WriteStop {
    if store.is_closed() {
        return WriteStop::Closed;
    }
    WriteStop::Failed
}

fn effective_completeness(completeness: Completeness, truncated: bool) -> Completeness {
    if truncated {
        return Completeness::Incomplete;
    }
    completeness
}

fn remove_staged_file(path: &Path) {
    if let Err(error) = fs::remove_file(path) {
        tracing::debug!(error = %error.kind(), "staged assistant result file was already gone");
    }
}

#[cfg(unix)]
mod platform {
    use std::fs::{self, DirBuilder, OpenOptions};
    use std::io;
    use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt, PermissionsExt};
    use std::path::Path;

    use super::StorageError;

    const PRIVATE_DIRECTORY_MODE: u32 = 0o700;
    const PRIVATE_FILE_MODE: u32 = 0o600;
    const GROUP_AND_OTHER_BITS: u32 = 0o077;
    const UNIX_MODE_BITS: u32 = 0o7777;
    const LEGACY_APPLICATION_MODE: u32 = 0o755;

    pub struct Owner {
        user_id: u32,
    }

    pub fn current_owner(base_directory: &Path) -> Result<Owner, StorageError> {
        let probe = tempfile::tempfile_in(base_directory).map_err(super::io_error)?;
        let metadata = probe.metadata().map_err(super::io_error)?;
        Ok(Owner {
            user_id: metadata.uid(),
        })
    }

    pub fn create_private_directory(directory: &Path, _owner: &Owner) -> io::Result<()> {
        DirBuilder::new()
            .mode(PRIVATE_DIRECTORY_MODE)
            .create(directory)
    }

    pub fn private_file_options() -> OpenOptions {
        let mut options = OpenOptions::new();
        options.mode(PRIVATE_FILE_MODE);
        options
    }

    fn is_legacy_application_directory(metadata: &fs::Metadata, owner: &Owner) -> bool {
        let owned_directory = metadata.is_dir() && metadata.uid() == owner.user_id;
        let legacy_permissions = metadata.mode() & UNIX_MODE_BITS == LEGACY_APPLICATION_MODE;
        owned_directory && legacy_permissions
    }

    pub fn restrict_legacy_application_directory(
        directory: &Path,
        owner: &Owner,
    ) -> Result<(), StorageError> {
        let metadata = fs::symlink_metadata(directory).map_err(super::io_error)?;
        if !is_legacy_application_directory(&metadata, owner) {
            return Ok(());
        }
        let handle = OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW)
            .open(directory)
            .map_err(super::io_error)?;
        let opened = handle.metadata().map_err(super::io_error)?;
        if !is_legacy_application_directory(&opened, owner) {
            return Ok(());
        }
        handle
            .set_permissions(fs::Permissions::from_mode(PRIVATE_DIRECTORY_MODE))
            .map_err(super::io_error)
    }

    pub fn verify_private_directory(directory: &Path, owner: &Owner) -> Result<(), StorageError> {
        let metadata = fs::symlink_metadata(directory).map_err(super::io_error)?;
        if !metadata.file_type().is_dir() {
            return Err(StorageError::UnsafeDirectory(
                "the result directory is not a plain directory".to_string(),
            ));
        }
        if metadata.uid() != owner.user_id {
            return Err(StorageError::UnsafeDirectory(
                "the result directory belongs to another user".to_string(),
            ));
        }
        let exposes_to_others = metadata.permissions().mode() & GROUP_AND_OTHER_BITS != 0;
        if exposes_to_others {
            return Err(StorageError::UnsafeDirectory(
                "the result directory is accessible to other users".to_string(),
            ));
        }
        Ok(())
    }
}

#[cfg(windows)]
mod platform {
    use std::ffi::{OsStr, c_void};
    use std::fs::{self, OpenOptions};
    use std::io;
    use std::iter::once;
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::fs::MetadataExt;
    use std::path::Path;

    use windows_sys::Win32::Foundation::{CloseHandle, ERROR_SUCCESS, HANDLE, LocalFree};
    use windows_sys::Win32::Security::Authorization::{
        ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW,
        ConvertStringSidToSidW, GetNamedSecurityInfoW, SDDL_REVISION_1, SE_FILE_OBJECT,
    };
    use windows_sys::Win32::Security::{
        ACCESS_ALLOWED_ACE, ACE_HEADER, ACL, ACL_SIZE_INFORMATION, AclSizeInformation, CopySid,
        DACL_SECURITY_INFORMATION, EqualSid, GetAce, GetAclInformation, GetLengthSid,
        GetSecurityDescriptorControl, GetTokenInformation, IsValidSid, OWNER_SECURITY_INFORMATION,
        PSECURITY_DESCRIPTOR, PSID, SE_DACL_PROTECTED, SECURITY_ATTRIBUTES, TOKEN_QUERY,
        TOKEN_USER, TokenUser,
    };
    use windows_sys::Win32::Storage::FileSystem::{CreateDirectoryW, FILE_ATTRIBUTE_REPARSE_POINT};
    use windows_sys::Win32::System::SystemServices::{
        ACCESS_ALLOWED_ACE_TYPE, ACCESS_DENIED_ACE_TYPE,
    };
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    use windows_sys::core::PWSTR;

    use super::StorageError;

    const OWNER_RIGHTS_SID_TEXT: &str = "S-1-3-4";
    const WIDE_TERMINATOR: u16 = 0;

    pub struct Owner {
        user_sid: Vec<u32>,
        user_sid_text: String,
        owner_rights_sid: Vec<u32>,
    }

    impl Owner {
        fn user_psid(&self) -> PSID {
            self.user_sid.as_ptr().cast_mut().cast()
        }

        fn owner_rights_psid(&self) -> PSID {
            self.owner_rights_sid.as_ptr().cast_mut().cast()
        }
    }

    fn is_owner_trustee(trustee: PSID, owner: &Owner) -> bool {
        if trustee.is_null() {
            return false;
        }
        // SAFETY: both pointers refer to valid SID buffers while owner and the DACL live.
        let is_user = unsafe { EqualSid(trustee, owner.user_psid()) } != 0;
        // SAFETY: both pointers refer to valid SID buffers while owner and the DACL live.
        let is_owner_rights = unsafe { EqualSid(trustee, owner.owner_rights_psid()) } != 0;
        is_user || is_owner_rights
    }

    struct OwnedHandle(HANDLE);

    impl Drop for OwnedHandle {
        fn drop(&mut self) {
            close_handle(self.0);
        }
    }

    fn close_handle(handle: HANDLE) {
        if handle.is_null() {
            return;
        }
        // SAFETY: the handle was opened by OpenProcessToken and is closed once here.
        unsafe { CloseHandle(handle) };
    }

    struct LocalMemory(*mut c_void);

    impl Drop for LocalMemory {
        fn drop(&mut self) {
            free_local_memory(self.0);
        }
    }

    fn free_local_memory(pointer: *mut c_void) {
        if pointer.is_null() {
            return;
        }
        // SAFETY: the pointer was allocated by a Win32 security API using LocalAlloc.
        unsafe { LocalFree(pointer) };
    }

    fn wide(text: &OsStr) -> Vec<u16> {
        text.encode_wide().chain(once(WIDE_TERMINATOR)).collect()
    }

    fn copy_sid(source: PSID) -> Result<Vec<u32>, StorageError> {
        // SAFETY: IsValidSid validates the structure of any non-null SID pointer.
        let valid = !source.is_null() && unsafe { IsValidSid(source) } != 0;
        if !valid {
            return Err(StorageError::Io("invalid Windows user SID".to_string()));
        }
        // SAFETY: source was validated by IsValidSid above.
        let byte_length = unsafe { GetLengthSid(source) };
        let word_count = usize::try_from(byte_length)
            .unwrap_or(0)
            .div_ceil(std::mem::size_of::<u32>());
        let mut buffer = vec![0_u32; word_count];
        // SAFETY: buffer is 4-byte aligned and holds at least byte_length bytes.
        let copied = unsafe { CopySid(byte_length, buffer.as_mut_ptr().cast(), source) };
        if copied == 0 {
            return Err(super::io_error(io::Error::last_os_error()));
        }
        Ok(buffer)
    }

    fn sid_to_string(source: PSID) -> Result<String, StorageError> {
        // SAFETY: IsValidSid validates the structure of any non-null SID pointer.
        let valid = !source.is_null() && unsafe { IsValidSid(source) } != 0;
        if !valid {
            return Err(StorageError::Io("invalid Windows user SID".to_string()));
        }
        let mut raw_text: PWSTR = std::ptr::null_mut();
        // SAFETY: source was validated by IsValidSid; ConvertSidToStringSidW allocates with LocalAlloc.
        let converted = unsafe { ConvertSidToStringSidW(source, &mut raw_text) };
        if converted == 0 || raw_text.is_null() {
            return Err(super::io_error(io::Error::last_os_error()));
        }
        let _memory = LocalMemory(raw_text.cast());
        wide_ptr_to_string(raw_text.cast_const())
    }

    fn wide_ptr_to_string(pointer: *const u16) -> Result<String, StorageError> {
        let mut len = 0_usize;
        // SAFETY: pointer is a non-null, NUL-terminated UTF-16 buffer from ConvertSidToStringSidW.
        while unsafe { *pointer.add(len) } != WIDE_TERMINATOR {
            len += 1;
        }
        // SAFETY: pointer is valid for `len` u16 units before the NUL terminator.
        let slice = unsafe { std::slice::from_raw_parts(pointer, len) };
        String::from_utf16(slice)
            .map_err(|_| StorageError::Io("invalid Windows user SID text".to_string()))
    }

    fn owner_rights_sid() -> Result<Vec<u32>, StorageError> {
        let sid_text = wide(OsStr::new(OWNER_RIGHTS_SID_TEXT));
        let mut raw_sid: PSID = std::ptr::null_mut();
        // SAFETY: sid_text is NUL-terminated; ConvertStringSidToSidW writes a LocalAlloc SID.
        let converted = unsafe { ConvertStringSidToSidW(sid_text.as_ptr(), &mut raw_sid) };
        if converted == 0 {
            return Err(super::io_error(io::Error::last_os_error()));
        }
        let _memory = LocalMemory(raw_sid);
        copy_sid(raw_sid)
    }

    pub fn current_owner(_base_directory: &Path) -> Result<Owner, StorageError> {
        let mut raw_token: HANDLE = std::ptr::null_mut();
        // SAFETY: GetCurrentProcess returns a pseudo-handle valid for OpenProcessToken.
        let opened = unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut raw_token) };
        if opened == 0 {
            return Err(super::io_error(io::Error::last_os_error()));
        }
        let token = OwnedHandle(raw_token);
        let mut needed: u32 = 0;
        // SAFETY: querying required buffer size with a null buffer is documented Win32 usage.
        unsafe {
            GetTokenInformation(token.0, TokenUser, std::ptr::null_mut(), 0, &mut needed);
        }
        if usize::try_from(needed).unwrap_or(0) < std::mem::size_of::<TOKEN_USER>() {
            return Err(super::io_error(io::Error::last_os_error()));
        }
        let words = usize::try_from(needed)
            .unwrap_or(0)
            .div_ceil(std::mem::size_of::<usize>());
        let mut buffer = vec![0_usize; words];
        // SAFETY: buffer is pointer-aligned and holds at least `needed` bytes for TOKEN_USER.
        let fetched = unsafe {
            GetTokenInformation(
                token.0,
                TokenUser,
                buffer.as_mut_ptr().cast(),
                needed,
                &mut needed,
            )
        };
        if fetched == 0 {
            return Err(super::io_error(io::Error::last_os_error()));
        }
        // SAFETY: GetTokenInformation succeeded and populated a TOKEN_USER at the buffer start.
        let user = unsafe { &*(buffer.as_ptr().cast::<TOKEN_USER>()) };
        Ok(Owner {
            user_sid: copy_sid(user.User.Sid)?,
            user_sid_text: sid_to_string(user.User.Sid)?,
            owner_rights_sid: owner_rights_sid()?,
        })
    }

    pub fn create_private_directory(directory: &Path, owner: &Owner) -> io::Result<()> {
        let sddl = format!(
            "O:{user_sid}D:P(A;OICI;FA;;;{user_sid})",
            user_sid = owner.user_sid_text
        );
        let descriptor_text = wide(OsStr::new(&sddl));
        let directory_text = wide(directory.as_os_str());
        let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        // SAFETY: both pointers reference live, NUL-terminated buffers for the duration of the call.
        let converted = unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                descriptor_text.as_ptr(),
                SDDL_REVISION_1,
                &mut descriptor,
                std::ptr::null_mut(),
            )
        };
        if converted == 0 {
            return Err(io::Error::last_os_error());
        }
        let _descriptor_guard = LocalMemory(descriptor);
        let attributes = SECURITY_ATTRIBUTES {
            nLength: u32::try_from(std::mem::size_of::<SECURITY_ATTRIBUTES>()).unwrap_or(u32::MAX),
            lpSecurityDescriptor: descriptor,
            bInheritHandle: 0,
        };
        // SAFETY: the path buffer is NUL-terminated and the descriptor stays valid until drop.
        let created = unsafe { CreateDirectoryW(directory_text.as_ptr(), &attributes) };
        if created == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    pub fn private_file_options() -> OpenOptions {
        OpenOptions::new()
    }

    fn verify_dacl_protected(descriptor: PSECURITY_DESCRIPTOR) -> Result<(), StorageError> {
        let mut control: u16 = 0;
        let mut revision: u32 = 0;
        // SAFETY: descriptor is a live security descriptor allocated by GetNamedSecurityInfoW.
        let read_control =
            unsafe { GetSecurityDescriptorControl(descriptor, &mut control, &mut revision) };
        if read_control == 0 {
            return Err(super::io_error(io::Error::last_os_error()));
        }
        if (control & SE_DACL_PROTECTED) == 0 {
            return Err(StorageError::UnsafeDirectory(
                "the result directory inherits permissions from its parent".to_string(),
            ));
        }
        Ok(())
    }

    fn verify_ace(ace_ptr: *mut c_void, owner: &Owner) -> Result<(), StorageError> {
        if ace_ptr.is_null() {
            return Err(StorageError::UnsafeDirectory(
                "the result directory has an unreadable access control entry".to_string(),
            ));
        }
        // SAFETY: GetAce returns a pointer to an ACE beginning with ACE_HEADER.
        let ace_type = u32::from(unsafe { (*(ace_ptr.cast::<ACE_HEADER>())).AceType });
        if ace_type == ACCESS_DENIED_ACE_TYPE {
            return Ok(());
        }
        if ace_type != ACCESS_ALLOWED_ACE_TYPE {
            return Err(StorageError::UnsafeDirectory(
                "the result directory has unexpected access permissions".to_string(),
            ));
        }
        // SAFETY: ace_type is ACCESS_ALLOWED_ACE_TYPE, so ace_ptr points to ACCESS_ALLOWED_ACE.
        let trustee = unsafe {
            let allowed = ace_ptr.cast::<ACCESS_ALLOWED_ACE>();
            (&raw const (*allowed).SidStart).cast_mut().cast::<c_void>()
        };
        if !is_owner_trustee(trustee, owner) {
            return Err(StorageError::UnsafeDirectory(
                "the result directory is accessible to other users".to_string(),
            ));
        }
        Ok(())
    }

    fn verify_ace_at(dacl: *const ACL, index: u32, owner: &Owner) -> Result<(), StorageError> {
        let mut ace_ptr: *mut c_void = std::ptr::null_mut();
        // SAFETY: index is within 0..info.AceCount for this valid DACL.
        let fetched = unsafe { GetAce(dacl, index, &mut ace_ptr) };
        if fetched == 0 {
            return Err(super::io_error(io::Error::last_os_error()));
        }
        verify_ace(ace_ptr, owner)
    }

    fn verify_dacl(dacl: *const ACL, owner: &Owner) -> Result<(), StorageError> {
        if dacl.is_null() {
            return Err(StorageError::UnsafeDirectory(
                "the result directory has no access control list".to_string(),
            ));
        }
        let mut info = ACL_SIZE_INFORMATION::default();
        let info_size = u32::try_from(std::mem::size_of::<ACL_SIZE_INFORMATION>()).unwrap_or(0);
        // SAFETY: dacl is non-null and info is a valid ACL_SIZE_INFORMATION output buffer.
        let queried = unsafe {
            GetAclInformation(dacl, (&raw mut info).cast(), info_size, AclSizeInformation)
        };
        if queried == 0 {
            return Err(super::io_error(io::Error::last_os_error()));
        }
        for index in 0..info.AceCount {
            verify_ace_at(dacl, index, owner)?;
        }
        Ok(())
    }

    pub fn verify_private_directory(directory: &Path, owner: &Owner) -> Result<(), StorageError> {
        let metadata = fs::symlink_metadata(directory).map_err(super::io_error)?;
        let is_reparse_point = metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0;
        if is_reparse_point || !metadata.file_type().is_dir() {
            return Err(StorageError::UnsafeDirectory(
                "the result directory is not a plain directory".to_string(),
            ));
        }
        let directory_text = wide(directory.as_os_str());
        let mut owner_sid: PSID = std::ptr::null_mut();
        let mut dacl: *mut ACL = std::ptr::null_mut();
        let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        // SAFETY: directory_text is NUL-terminated; output pointers are valid stack locals.
        let status = unsafe {
            GetNamedSecurityInfoW(
                directory_text.as_ptr(),
                SE_FILE_OBJECT,
                OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
                &mut owner_sid,
                std::ptr::null_mut(),
                &mut dacl,
                std::ptr::null_mut(),
                &mut descriptor,
            )
        };
        if status != ERROR_SUCCESS {
            return Err(super::io_error(io::Error::from_raw_os_error(
                i32::try_from(status).unwrap_or(i32::MAX),
            )));
        }
        let _descriptor = LocalMemory(descriptor);
        // SAFETY: both SIDs are valid while owner and descriptor stay alive.
        let same_owner =
            !owner_sid.is_null() && unsafe { EqualSid(owner_sid, owner.user_psid()) } != 0;
        if !same_owner {
            return Err(StorageError::UnsafeDirectory(
                "the result directory belongs to another user".to_string(),
            ));
        }
        verify_dacl_protected(descriptor)?;
        verify_dacl(dacl.cast_const(), owner)
    }
}
