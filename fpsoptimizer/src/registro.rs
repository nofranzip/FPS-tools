//! El registro de Windows. Fuera de Windows es uno de mentira en memoria, para probar.
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Raiz {
    Pc,      // HKEY_LOCAL_MACHINE
    Usuario, // HKEY_CURRENT_USER
}

/// Un valor tal cual está guardado, del tipo que sea: así se puede devolver idéntico.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Dato {
    pub tipo: u32,
    pub bytes: Vec<u8>,
}

impl Dato {
    pub fn numero(n: u32) -> Self {
        Self { tipo: 4, bytes: n.to_le_bytes().to_vec() }
    }
    pub fn texto(t: &str) -> Self {
        Self { tipo: 1, bytes: t.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect() }
    }
    pub fn binario(b: &[u8]) -> Self {
        Self { tipo: 3, bytes: b.to_vec() }
    }
    pub fn como_numero(&self) -> Option<u64> {
        match self.tipo {
            4 => Some(u32::from_le_bytes(self.bytes.get(..4)?.try_into().ok()?) as u64),
            11 => Some(u64::from_le_bytes(self.bytes.get(..8)?.try_into().ok()?)),
            3 if self.bytes.len() == 8 => Some(u64::from_le_bytes(self.bytes[..].try_into().ok()?)),
            3 if self.bytes.len() == 4 => Some(u32::from_le_bytes(self.bytes[..].try_into().ok()?) as u64),
            _ => None,
        }
    }
    pub fn como_texto(&self) -> Option<String> {
        if !matches!(self.tipo, 1 | 2) {
            return None;
        }
        let v: Vec<u16> = self.bytes.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|c| *c != 0).collect();
        Some(String::from_utf16_lossy(&v))
    }
    /// Mismo valor, aunque uno de los textos no traiga el cero final.
    pub fn igual(&self, otro: &Dato) -> bool {
        self == otro || (self.tipo == otro.tipo && self.como_texto().is_some() && self.como_texto() == otro.como_texto())
    }
}

pub fn texto(r: Raiz, ruta: &str, nombre: &str) -> Option<String> {
    leer(r, ruta, nombre).ok()??.como_texto()
}
pub fn numero(r: Raiz, ruta: &str, nombre: &str) -> Option<u64> {
    leer(r, ruta, nombre).ok()??.como_numero()
}

pub use imp::*;

#[cfg(windows)]
mod imp {
    use super::{Dato, Raiz};
    use std::io::{ErrorKind, Result};
    use winreg::enums::*;
    use winreg::{RegKey, RegValue};

    fn raiz(r: Raiz) -> RegKey {
        RegKey::predef(if r == Raiz::Pc { HKEY_LOCAL_MACHINE } else { HKEY_CURRENT_USER })
    }
    fn nada<T>(r: Result<T>) -> Result<Option<T>> {
        match r {
            Ok(v) => Ok(Some(v)),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }
    fn tipo(n: u32) -> RegType {
        match n {
            1 => REG_SZ,
            2 => REG_EXPAND_SZ,
            3 => REG_BINARY,
            4 => REG_DWORD,
            5 => REG_DWORD_BIG_ENDIAN,
            6 => REG_LINK,
            7 => REG_MULTI_SZ,
            11 => REG_QWORD,
            _ => REG_NONE,
        }
    }
    pub fn leer(r: Raiz, ruta: &str, nombre: &str) -> Result<Option<Dato>> {
        let Some(k) = nada(raiz(r).open_subkey(ruta))? else { return Ok(None) };
        Ok(nada(k.get_raw_value(nombre))?.map(|v| Dato { tipo: v.vtype as u32, bytes: v.bytes.to_vec() }))
    }
    pub fn escribir(r: Raiz, ruta: &str, nombre: &str, d: &Dato) -> Result<()> {
        let (k, _) = raiz(r).create_subkey_with_flags(ruta, KEY_SET_VALUE)?;
        k.set_raw_value(nombre, &RegValue { bytes: d.bytes.clone().into(), vtype: tipo(d.tipo) })
    }
    pub fn borrar(r: Raiz, ruta: &str, nombre: &str) -> Result<()> {
        let Some(k) = nada(raiz(r).open_subkey_with_flags(ruta, KEY_SET_VALUE))? else { return Ok(()) };
        nada(k.delete_value(nombre)).map(drop)
    }
    pub fn claves(r: Raiz, ruta: &str) -> Vec<String> {
        raiz(r).open_subkey(ruta).map(|k| k.enum_keys().flatten().collect()).unwrap_or_default()
    }
    pub fn valores(r: Raiz, ruta: &str) -> Vec<String> {
        raiz(r).open_subkey(ruta).map(|k| k.enum_values().flatten().map(|v| v.0).collect()).unwrap_or_default()
    }
}

#[cfg(not(windows))]
mod imp {
    use super::{Dato, Raiz};
    use std::collections::BTreeMap;
    use std::io::Result;
    use std::sync::Mutex;

    static TODO: Mutex<BTreeMap<(bool, String, String), Dato>> = Mutex::new(BTreeMap::new());

    fn c(r: Raiz, ruta: &str, nombre: &str) -> (bool, String, String) {
        (r == Raiz::Pc, ruta.to_lowercase(), nombre.to_lowercase())
    }
    pub fn leer(r: Raiz, ruta: &str, nombre: &str) -> Result<Option<Dato>> {
        Ok(TODO.lock().unwrap().get(&c(r, ruta, nombre)).cloned())
    }
    pub fn escribir(r: Raiz, ruta: &str, nombre: &str, d: &Dato) -> Result<()> {
        TODO.lock().unwrap().insert(c(r, ruta, nombre), d.clone());
        Ok(())
    }
    pub fn borrar(r: Raiz, ruta: &str, nombre: &str) -> Result<()> {
        TODO.lock().unwrap().remove(&c(r, ruta, nombre));
        Ok(())
    }
    pub fn claves(_: Raiz, _: &str) -> Vec<String> {
        vec![]
    }
    pub fn valores(r: Raiz, ruta: &str) -> Vec<String> {
        let ruta = ruta.to_lowercase();
        TODO.lock().unwrap().keys().filter(|k| k.0 == (r == Raiz::Pc) && k.1 == ruta).map(|k| k.2.clone()).collect()
    }
}
