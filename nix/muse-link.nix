{
  lib,
  python3,
  python3Packages,
  fetchurl,
  cacert,
  emptyDirectory,
  runCommand,
}:

let
  # The official Muse Gadget SDK, pinned to the same commit and archive hash as muse-link/Dockerfile.
  musegadget = python3Packages.buildPythonPackage {
    pname = "musegadget";
    version = "0.1.0"; # the SDK's own version; the commit is pinned by src below
    pyproject = true;
    src = fetchurl {
      url = "https://github.com/facebookincubator/muse-gadget-sdk/archive/7696fe129f933e944501b7071010f7c6a62ab1d4.tar.gz";
      hash = "sha256-9reQAgld1auXOqTNcw/UoBkSVCH1RPXhcSg9j+OzbAQ=";
    };
    sourceRoot = "muse-gadget-sdk-7696fe129f933e944501b7071010f7c6a62ab1d4/linux";
    build-system = [ python3Packages.setuptools ];
    dependencies = with python3Packages; [
      cryptography
      websockets
      # Bluetooth pairing talks to BlueZ over D-Bus.
      dbus-python
      pygobject3
    ];
    doCheck = false;
    meta.license = lib.licenses.asl20;
  };
  # The SDK refuses to connect while the trust store holds roots Mozilla distrusted after the
  # eMudhra key compromise, and warns about retired ones. Drop exactly the certificates the SDK's own
  # check names, so the bundle follows the pinned SDK rather than a hand-kept list.
  trustStore =
    runCommand "muse-link-ca-bundle"
      { nativeBuildInputs = [ (python3.withPackages (_: [ musegadget ])) ]; }
      ''
        python3 - ${cacert}/etc/ssl/certs/ca-no-trust-rules-bundle.crt > $out <<'PY'
        import base64, re, sys
        from musegadget.tls import distrusted_name
        text = open(sys.argv[1]).read()
        pems = re.findall(r"-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----", text, re.S)
        kept = [p for p in pems if not distrusted_name(base64.b64decode("".join(p.splitlines()[1:-1])))]
        print(f"kept {len(kept)} of {len(pems)} certificates", file=sys.stderr)
        sys.stdout.write("\n".join(kept) + "\n")
        PY
      '';
in
python3Packages.buildPythonApplication {
  pname = "muse-link";
  version = "0.1.0";
  pyproject = true;
  src = lib.fileset.toSource {
    root = ../muse-link;
    fileset = lib.fileset.unions [
      ../muse-link/pyproject.toml
      ../muse-link/src
      ../muse-link/tests
    ];
  };
  build-system = [ python3Packages.setuptools ];
  dependencies = [ musegadget ];
  nativeCheckInputs = [ python3Packages.pytestCheckHook ];
  # Use only the filtered bundle above, never /etc/ssl/certs.
  makeWrapperArgs = [
    "--set"
    "SSL_CERT_FILE"
    "${trustStore}"
    "--set"
    "SSL_CERT_DIR"
    "${emptyDirectory}"
  ];
  meta = {
    description = "Post notifications to a Muse side chat as a send-only gadget";
    license = lib.licenses.asl20;
    mainProgram = "muse-link";
    platforms = lib.platforms.linux;
  };
}
