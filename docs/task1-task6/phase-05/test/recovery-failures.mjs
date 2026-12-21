import assert from "node:assert/strict";

export async function stageFailures({run,sql,dst,targetAdmin,targetDb,targetSet,anchor,gate,revision}) {
  const results=[];
  function rejected(label,args,pattern) {
    const attempt=run(dst,args,{allowError:true});
    assert.notEqual(attempt.code,0,label);
    assert.match(attempt.err+attempt.out,pattern,label);
    results.push("PASS "+label+" exit="+attempt.code+" matched expected rejection");
  }
  const mutate=(script)=>run(dst,["bash","-euc",script,"negative",targetSet]).out.trim();
  const makeCopy=(edit)=>mutate('d=$(mktemp -d /tmp/t16-negative-XXXXXX); cp "$1"/* "$d"; '+edit+'; echo "$d"');
  let copy=makeCopy('rm "$d/postgres.dump.gpg"');
  rejected("missing dump",[...gate,"verify",copy,anchor,revision],/stage=integrity/);
  copy=makeCopy('rm "$d/uploads.tar.gz.gpg"');
  rejected("missing uploads",[...gate,"verify",copy,anchor,revision],/stage=integrity/);
  copy=makeCopy('printf damaged >> "$d/postgres.dump.gpg"');
  rejected("corrupt checksum",[...gate,"verify",copy,anchor,revision],/stage=integrity/);
  rejected("wrong detached anchor",[...gate,"verify",targetSet,"0".repeat(64),revision],/stage=integrity/);
  rejected("wrong build revision",[...gate,"verify",targetSet,anchor,"0".repeat(40)],/stage=release/);
  rejected("wrong key (unrelated fixture keypair)",[...gate.slice(0,2),"T16_TEST_WRONG_KEY=1",
    ...gate.slice(2),"verify",targetSet,anchor,revision],/stage=decryption/);
  copy=makeCopy(`sed -i '/^migration[[:space:]]/ s/20261219011000_catalog_prices/20261219011000_wrong_catalog/' "$d/manifest.tsv";
    (cd "$d"; sha256sum postgres.dump.gpg uploads.tar.gz.gpg manifest.tsv > SHA256SUMS)`);
  const wrongMigration=run(dst,["sha256sum",copy+"/manifest.tsv"]).out.split(" ")[0];
  rejected("incompatible migration",[...gate,"verify",copy,wrongMigration,revision],/stage=migration_contract/);
  // This malformed archive contains a fixture symlink. The valid GPG and checksums exercise archive validation.
  copy=makeCopy(`mkdir "$d/bad" "$d/gpg"; chmod 700 "$d/gpg"; ln -s absent.jpg "$d/bad/not-a-regular-file.jpg";
    tar -czf "$d/bad.tgz" -C "$d/bad" .;
    gpg --no-options --homedir "$d/gpg" --batch --yes --trust-model always --recipient-file /vault/public/recipient.asc
      --output "$d/uploads.tar.gz.gpg" --encrypt "$d/bad.tgz";
    plain=$(stat -c %s "$d/bad.tgz"); enc=$(stat -c %s "$d/uploads.tar.gz.gpg");
    sed -i -E "s/^(upload_archive_bytes\\s+)[0-9]+/\\1$plain/; s/^(stored_upload_bytes\\s+)[0-9]+/\\1$enc/" "$d/manifest.tsv";
    rm -rf "$d/bad" "$d/gpg" "$d/bad.tgz";
    (cd "$d"; sha256sum postgres.dump.gpg uploads.tar.gz.gpg manifest.tsv > SHA256SUMS)`.replace("recipient.asc\n","recipient.asc "));
  const badArchive=run(dst,["sha256sum",copy+"/manifest.tsv"]).out.split(" ")[0];
  rejected("unsafe tar member",[...gate,"verify",copy,badArchive,revision],/stage=unsafe_archive/);
  rejected("uploads mounted read-only",[...gate,"probe-output","/input"],/stage=uploads_permissions/);
  rejected("restore guard refuses a populated DB",[...gate,"restore",targetSet,anchor,revision],/target database is not empty/);

  // An actual pg_restore attempts DDL in a separate disposable database under a denied role.
  const invalidDb="sneakerstore_recovery_disposable";
  sql(dst,targetAdmin,"postgres","CREATE DATABASE "+invalidDb+";");
  const failure=run(dst,["bash","-c",`set -euo pipefail; umask 077;
    dir=$(mktemp -d /tmp/t16-pg-negative-XXXXXX); trap 'rm -rf "$dir"' EXIT;
    mkdir -m 700 "$dir/key"; cp -a /vault/keys/. "$dir/key/";
    gpg --no-options --homedir "$dir/key" --batch --quiet --decrypt "$1/postgres.dump.gpg" > "$dir/db.dump" 2>/dev/null;
    gpgconf --homedir "$dir/key" --kill gpg-agent >/dev/null 2>&1 || true;
    pg_restore --single-transaction --exit-on-error --no-owner --no-privileges --role=ss_readonly
      -U t16_recovery_admin -d sneakerstore_recovery_disposable "$dir/db.dump"`.replace("ss_readonly\n","ss_readonly "), "fixture",targetSet],{allowError:true});
  assert.notEqual(failure.code,0);
  assert.match(failure.err,/permission denied/i);
  assert.equal(sql(dst,targetAdmin,invalidDb,"select count(*) from pg_tables where schemaname='public';"),"0");
  results.push("PASS pg_restore under denied role failed and left zero public tables in the disposable DB");
  assert.equal(sql(dst,targetAdmin,targetDb,"select count(*) from users where id='buyer';"),"1");
  run(dst,["bash","-c","! find /tmp -maxdepth 1 -type d -name 't16-recovery-*' | grep -q ."]);
  return results;
}
