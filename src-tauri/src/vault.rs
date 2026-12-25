// Apache-2.0. Only a DPAPI-wrapped, current-user key is written to disk.
use std::{
    fs::{self, File},
    io::{self, Write},
    path::Path,
    ptr::{null, null_mut},
};
use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};

fn dpapi(bytes: &mut [u8], protect: bool) -> io::Result<Vec<u8>> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_mut_ptr(),
    };
    let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: null_mut() };
    // Windows owns the output buffer until we copy it and call LocalFree.
    unsafe {
        let ok = if protect {
            CryptProtectData(&input, null(), null(), null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        } else {
            CryptUnprotectData(&input, null_mut(), null(), null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        };
        if ok == 0 || out.pbData.is_null() {
            return Err(io::Error::last_os_error());
        }
        let data = std::slice::from_raw_parts_mut(out.pbData, out.cbData as usize);
        let copy = data.to_vec();
        data.fill(0);
        LocalFree(out.pbData.cast());
        Ok(copy)
    }
}

pub fn open(dir: &Path) -> io::Result<Vec<u8>> {
    fs::create_dir_all(dir)?;
    let path = dir.join("mail-key.dpapi");
    if path.try_exists()? {
        if fs::metadata(&path)?.len() > 4096 {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let key = dpapi(&mut fs::read(path)?, false)?;
        if key.len() != 32 {
            return Err(io::ErrorKind::InvalidData.into());
        }
        return Ok(key);
    }
    let mut key = vec![0; 32];
    // The system RNG writes exactly 32 bytes to this allocation on success.
    if unsafe { BCryptGenRandom(null_mut(), key.as_mut_ptr(), 32, BCRYPT_USE_SYSTEM_PREFERRED_RNG) } != 0 {
        return Err(io::Error::other("Windows RNG unavailable"));
    }
    let blob = dpapi(&mut key, true)?;
    File::create_new(path)?.write_all(&blob)?;
    Ok(key)
}
