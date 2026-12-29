package tech.positroid.budget;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.security.KeyStore;
import java.security.MessageDigest;
import static java.nio.charset.StandardCharsets.UTF_8;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class SessionVault {
    private static final String ALIAS = "budget-session-v1";
    private final SharedPreferences preferences;

    SessionVault(Context context) {
        preferences = context.getSharedPreferences("private", Context.MODE_PRIVATE);
    }

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    private String slot(String name) throws Exception {
        if (name.equals("session")) return name;
        return Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(name.getBytes(UTF_8)), Base64.NO_WRAP);
    }

    String read(String name) {
        try {
            String data = preferences.getString(slot(name), "");
            if (data.isEmpty()) return "";
            String[] parts = data.split(":");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128,
                    Base64.decode(parts[0], Base64.NO_WRAP)));
            // Preserve session compatibility with 1.0.0. Bind every new value to its owner and purpose.
            if (!name.equals("session")) cipher.updateAAD(name.getBytes(UTF_8));
            return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)),
                    java.nio.charset.StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    boolean write(String name, String value) {
        try {
            if (value.isEmpty()) return preferences.edit().remove(slot(name)).commit();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            if (!name.equals("session")) cipher.updateAAD(name.getBytes(UTF_8));
            byte[] data = cipher.doFinal(value.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            return preferences.edit().putString(slot(name), Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)
                    + ":" + Base64.encodeToString(data, Base64.NO_WRAP)).commit();
        } catch (Exception e) {
            return false;
        }
    }
}
