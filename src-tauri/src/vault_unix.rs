// Apache-2.0. The mail key lives in the macOS Keychain or in the Linux Secret
// Service. Nothing next to the encrypted files can open them.
use std::{
    fs::{DirBuilder, File},
    io::{self, Read},
    os::unix::fs::DirBuilderExt,
    path::Path,
};

const APP: &str = "com.innovaly.iclaremail";
const FILES: [&str; 3] = ["mail-sessions.sqlite", "ai-profiles.sqlite", "mail-copy.sqlite"];

pub fn open(dir: &Path) -> io::Result<Vec<u8>> {
    DirBuilder::new().recursive(true).mode(0o700).create(dir)?;
    if let Some(key) = store::find()? {
        return valid(key);
    }
    // A locked store can look empty. Never replace the key of existing mail:
    // this launch keeps accounts in memory and the files stay as they are.
    for file in FILES {
        if dir.join(file).try_exists()? {
            return Err(io::Error::other("The key of the saved mail is unavailable"));
        }
    }
    let mut key = vec![0; 32];
    File::open("/dev/urandom")?.read_exact(&mut key)?;
    store::add(&key)?;
    // Use the key only once the system returns it.
    match store::find()? {
        Some(saved) if saved == key => Ok(key),
        _ => Err(io::Error::other("The system did not keep the mail key")),
    }
}

fn valid(key: Vec<u8>) -> io::Result<Vec<u8>> {
    if key.len() == 32 {
        Ok(key)
    } else {
        Err(io::ErrorKind::InvalidData.into())
    }
}

#[cfg(target_os = "macos")]
mod store {
    use super::APP;
    use std::{
        ffi::c_void,
        io,
        ptr::{null, null_mut},
    };

    const ACCOUNT: &str = "mail-key";
    const NOT_FOUND: i32 = -25300;

    // The item is readable only by this application, identified by its signature.
    #[link(name = "Security", kind = "framework")]
    extern "C" {
        fn SecKeychainFindGenericPassword(
            keychain: *const c_void,
            service_len: u32,
            service: *const u8,
            account_len: u32,
            account: *const u8,
            len: *mut u32,
            data: *mut *mut c_void,
            item: *mut *mut c_void,
        ) -> i32;
        fn SecKeychainAddGenericPassword(
            keychain: *const c_void,
            service_len: u32,
            service: *const u8,
            account_len: u32,
            account: *const u8,
            len: u32,
            data: *const c_void,
            item: *mut *mut c_void,
        ) -> i32;
        fn SecKeychainItemFreeContent(attributes: *mut c_void, data: *mut c_void) -> i32;
    }

    fn failed(status: i32) -> io::Error {
        io::Error::other(format!("Keychain error {status}"))
    }

    pub fn find() -> io::Result<Option<Vec<u8>>> {
        let (mut len, mut data) = (0, null_mut());
        // The Keychain owns the buffer until SecKeychainItemFreeContent.
        unsafe {
            let status = SecKeychainFindGenericPassword(
                null(),
                APP.len() as u32,
                APP.as_ptr(),
                ACCOUNT.len() as u32,
                ACCOUNT.as_ptr(),
                &mut len,
                &mut data,
                null_mut(),
            );
            if status == NOT_FOUND {
                return Ok(None);
            }
            if status != 0 || data.is_null() {
                return Err(failed(status));
            }
            let bytes = std::slice::from_raw_parts_mut(data.cast::<u8>(), len as usize);
            let key = bytes.to_vec();
            bytes.fill(0);
            SecKeychainItemFreeContent(null_mut(), data);
            Ok(Some(key))
        }
    }

    pub fn add(key: &[u8]) -> io::Result<()> {
        let status = unsafe {
            SecKeychainAddGenericPassword(
                null(),
                APP.len() as u32,
                APP.as_ptr(),
                ACCOUNT.len() as u32,
                ACCOUNT.as_ptr(),
                key.len() as u32,
                key.as_ptr().cast(),
                null_mut(),
            )
        };
        if status == 0 { Ok(()) } else { Err(failed(status)) }
    }
}

#[cfg(target_os = "linux")]
mod store {
    use super::APP;
    use std::{
        ffi::{c_char, c_int, c_void, CStr, CString},
        io,
        ptr::{null, null_mut},
    };

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Attribute {
        name: *const c_char,
        kind: c_int,
    }
    // Public layout of SecretSchema in libsecret 0.x, including its padding.
    #[repr(C)]
    struct Schema {
        name: *const c_char,
        flags: c_int,
        attributes: [Attribute; 32],
        reserved: c_int,
        padding: [*const c_void; 7],
    }
    #[repr(C)]
    struct GError {
        domain: u32,
        code: c_int,
        message: *const c_char,
    }

    #[link(name = "secret-1")]
    extern "C" {
        fn secret_password_lookup_sync(
            schema: *const Schema,
            cancellable: *mut c_void,
            error: *mut *mut GError,
            ...
        ) -> *mut c_char;
        fn secret_password_store_sync(
            schema: *const Schema,
            collection: *const c_char,
            label: *const c_char,
            password: *const c_char,
            cancellable: *mut c_void,
            error: *mut *mut GError,
            ...
        ) -> c_int;
        fn secret_password_free(password: *mut c_char);
    }
    #[link(name = "glib-2.0")]
    extern "C" {
        fn g_error_free(error: *mut GError);
    }

    const ATTRIBUTE: &CStr = c"application";

    fn schema(name: &CStr) -> Schema {
        let mut attributes = [Attribute { name: null(), kind: 0 }; 32];
        attributes[0].name = ATTRIBUTE.as_ptr();
        Schema { name: name.as_ptr(), flags: 0, attributes, reserved: 0, padding: [null(); 7] }
    }

    // Takes ownership of the error. The message never contains the secret.
    unsafe fn failed(error: *mut GError) -> io::Error {
        let text = CStr::from_ptr((*error).message).to_string_lossy().into_owned();
        g_error_free(error);
        io::Error::other(text)
    }

    pub fn find() -> io::Result<Option<Vec<u8>>> {
        let app = CString::new(APP)?;
        let schema = schema(&app);
        unsafe {
            let mut error = null_mut();
            let text = secret_password_lookup_sync(
                &schema,
                null_mut(),
                &mut error,
                ATTRIBUTE.as_ptr(),
                app.as_ptr(),
                null::<c_char>(),
            );
            if !error.is_null() {
                return Err(failed(error));
            }
            if text.is_null() {
                return Ok(None);
            }
            let key = decode(CStr::from_ptr(text).to_bytes());
            secret_password_free(text);
            key.map(Some).ok_or_else(|| io::ErrorKind::InvalidData.into())
        }
    }

    pub fn add(key: &[u8]) -> io::Result<()> {
        let app = CString::new(APP)?;
        let schema = schema(&app);
        let text: String = key.iter().map(|b| format!("{b:02x}")).collect();
        let text = CString::new(text)?;
        unsafe {
            let mut error = null_mut();
            let saved = secret_password_store_sync(
                &schema,
                c"default".as_ptr(),
                c"iClare Mail".as_ptr(),
                text.as_ptr(),
                null_mut(),
                &mut error,
                ATTRIBUTE.as_ptr(),
                app.as_ptr(),
                null::<c_char>(),
            );
            if !error.is_null() {
                return Err(failed(error));
            }
            if saved == 0 {
                return Err(io::Error::other("Secret Service refused the key"));
            }
        }
        Ok(())
    }

    fn decode(text: &[u8]) -> Option<Vec<u8>> {
        if text.len() % 2 != 0 {
            return None;
        }
        text.chunks(2)
            .map(|pair| u8::from_str_radix(std::str::from_utf8(pair).ok()?, 16).ok())
            .collect()
    }
}
