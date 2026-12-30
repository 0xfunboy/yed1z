/** Offline ZIP32 writer for the product and the disposable workspace probe. */
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

type Profile = 'product' | 'probe';
const common = ['LICENSE.md', 'package.json', 'README.md'];
const web = [
    'app.js', 'cockpit.css', 'cockpit.html', 'cockpit.js', 'favicon.svg', 'index.html', 'logo.png', 'style.css',
    'guide-agents.webp', 'guide-connections.webp', 'guide-journey.webp', 'guide-mission-access-rc6.png',
    'guide-project-developers.webp',     'guide-server-folders-rc6.png', 'guide-task-discussion-rc6.png',     'guide-team-journey.webp', 'guide-team-profile-rc6.png', 'guide-workspace.webp',
];
const notices = 'dist/THIRD_PARTY_NOTICES.md';
const productFiles = [...common, 'media/icon.svg', 'dist/extension.cjs', notices, ...web.map(file => 'web/' + file)];
const probeFiles = [...common, 'extension.cjs'];
const ignore = '**/*\n!package.json\n!README.md\n!LICENSE.md\n!dist/**\n!web/**\n!media/**\n';
const types = new Map(Object.entries({
    '.cjs': 'application/octet-stream', '.css': 'text/css', '.html': 'text/html',
    '.js': 'application/javascript', '.json': 'application/json', '.md': 'text/markdown',
    '.png': 'image/png', '.svg': 'image/svg+xml', '.vsixmanifest': 'text/xml', '.webp': 'image/webp',
}));

function payload(root: string, profile: Profile) {
    const product = profile === 'product';
    const allowed = new Set(product ? productFiles : probeFiles);
    const files = new Map<string, Buffer>();
    let total = 0;
    function visit(prefix: string) {
        const directory = join(root, prefix);
        assert(lstatSync(directory).isDirectory(), 'Invalid extension directory');
        for (const name of readdirSync(directory)) {
            const file = prefix + name;
            const path = join(root, file);
            const info = lstatSync(path);
            // The checkout also carries TypeScript sources outside the delivery.
            if (product && file === 'src' && info.isDirectory()) continue;
            if (product && ['dist', 'media', 'web'].includes(file) && info.isDirectory()) {
                visit(file + '/');
                continue;
            }
            assert(allowed.has(file) || (product && file === '.vscodeignore'), 'Unsupported VSIX member ' + file);
            assert(info.isFile() && info.nlink === 1 && info.size > 0 && info.size <= 16 * 1024 ** 2, 'Invalid VSIX input ' + file);
            assert((total += info.size) <= 64 * 1024 ** 2, 'Extension exceeds ZIP budget');
            const bytes = readFileSync(path);
            assert.equal(bytes.length, info.size, 'Changed VSIX input');
            files.set(file, bytes);
        }
    }
    visit('');
    if (product) {
        assert.equal(files.get('.vscodeignore')?.toString('utf8').replaceAll('\r\n', '\n'), ignore, 'Review changed VSIX packaging rules');
        files.delete('.vscodeignore');
    }
    const required = product ? [...common, 'media/icon.svg', 'dist/extension.cjs', 'web/app.js', 'web/logo.png'] : probeFiles;
    for (const file of required) assert(files.has(file), 'Missing VSIX member ' + file);
    if (product && files.has('web/index.html')) {
        assert(files.has(notices), 'Missing VSIX third-party notices');
        for (const file of productFiles) assert(files.has(file), 'Missing VSIX member ' + file);
    }
    return files;
}

const encode = (value: unknown) => {
    assert(typeof value === 'string' && value.trim() && value.length <= 1024 &&
        !/[\u0000-\u001f\ud800-\udfff\ufffe\uffff]/u.test(value), 'Invalid VSIX text');
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;').replaceAll("'", '&apos;');
};

const xml = '<?xml version="1.0" encoding="utf-8"?>';
function manifest(bytes: Buffer, profile: Profile) {
    const pkg = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    const product = profile === 'product';
    const fields = ['name', 'publisher', 'version', 'description', 'engines', 'main', 'activationEvents', 'extensionKind', 'capabilities'];
    if (product) fields.push('displayName', 'icon', 'type', 'license', 'categories', 'contributes');
    assert.deepEqual(Object.keys(pkg).sort(), fields.sort(), 'Unsupported extension manifest fields');
    assert.equal(pkg.name, product ? 'haloforge' : 'rc4-workspace-probe');
    assert.equal(pkg.publisher, product ? 'funboy' : 'yed1z-qa');
    assert.equal(pkg.main, product ? './dist/extension.cjs' : './extension.cjs');
    assert(typeof pkg.version === 'string' && /^\d+\.\d+\.\d+(?:-rc\.\d+)?$/.test(pkg.version), 'Invalid extension version');
    assert.deepEqual(Object.keys(pkg.engines), ['vscode']);
    assert(typeof pkg.engines.vscode === 'string' && /^\^1\.\d+\.\d+$/.test(pkg.engines.vscode), 'Unsupported VS Code engine');
    assert.deepEqual(pkg.extensionKind, ['workspace']);
    assert.deepEqual(pkg.activationEvents, product ? ['onView:haloforge.chat', 'onStartupFinished'] : ['onStartupFinished', '*']);
    if (product) {
        assert.equal(pkg.icon, 'web/logo.png');
        assert.equal(pkg.type, 'module');
        assert.equal(pkg.license, 'SEE LICENSE.md');
        assert.deepEqual(pkg.categories, ['AI', 'Other']);
        assert.deepEqual(Object.keys(pkg.contributes).sort(), ['commands', 'configuration', 'menus', 'views', 'viewsContainers']);
    }
    // Preserve the whitespace and ordering of the qualified VSIX 2.0 metadata.
    const prop = (key: string, value: string) => '\t\t\t\t<Property Id="Microsoft.VisualStudio.Code.' + key + '" Value="' + value + '" />';
    const asset = (key: string, path: string) => '<Asset Type="Microsoft.VisualStudio.' + key + '" Path="extension/' + path + '" Addressable="true" />';
    const lines = [
        xml,
        '\t<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">',
        '\t\t<Metadata>',
        '\t\t\t<Identity Language="en-US" Id="' + pkg.name + '" Version="' + pkg.version + '" Publisher="' + pkg.publisher + '" />',
        '\t\t\t<DisplayName>' + encode(product ? pkg.displayName : pkg.name) + '</DisplayName>',
        '\t\t\t<Description xml:space="preserve">' + encode(pkg.description) + '</Description>',
        '\t\t\t<Tags></Tags>',
        '\t\t\t<Categories>' + (product ? pkg.categories.join(',') : '') + '</Categories>',
        '\t\t\t<GalleryFlags>Public</GalleryFlags>', '\t\t\t',
        '\t\t\t<Properties>',
        prop('Engine', pkg.engines.vscode), prop('ExtensionDependencies', ''), prop('ExtensionPack', ''),
        prop('ExtensionKind', pkg.extensionKind.join(',')), prop('LocalizedLanguages', ''), prop('EnabledApiProposals', ''),
        '\t\t\t\t', prop('ExecutesCode', 'true'), ...Array(6).fill('\t\t\t\t'),
        '\t\t\t\t<Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true" />',
        '\t\t\t\t<Property Id="Microsoft.VisualStudio.Services.Content.Pricing" Value="Free"/>',
        '', '\t\t\t\t', '\t\t\t\t', '\t\t\t</Properties>',
        '\t\t\t<License>extension/LICENSE.md</License>',
        '\t\t\t' + (product ? '<Icon>extension/' + pkg.icon + '</Icon>' : ''),
        '\t\t</Metadata>', '\t\t<Installation>', '\t\t\t<InstallationTarget Id="Microsoft.VisualStudio.Code"/>',
        '\t\t</Installation>', '\t\t<Dependencies/>', '\t\t<Assets>',
        '\t\t\t' + asset('Code.Manifest', 'package.json'),
        '\t\t\t' + asset('Services.Content.Details', 'readme.md'),
        asset('Services.Content.License', 'LICENSE.md'),
    ];
    if (product) lines.push(asset('Services.Icons.Default', pkg.icon));
    return Buffer.from([...lines, '\t\t</Assets>', '\t</PackageManifest>'].join('\n'));
}

function contentTypes(entries: string[]) {
    const extensions = [...new Set(entries.map(extname))].sort();
    const defaults = extensions.map(ext => {
        assert(types.has(ext), 'Unsupported VSIX content type');
        return '<Default Extension="' + ext + '" ContentType="' + types.get(ext) + '"/>';
    });
    return Buffer.from(xml + '\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + defaults.join('') + '</Types>\n');
}

function zip(entries: Map<string, Buffer>) {
    const data: Buffer[] = [], directory: Buffer[] = [];
    let offset = 0;
    for (const [file, bytes] of entries) {
        const name = Buffer.from(file);
        const compressed = deflateRawSync(bytes, { level: 6 });
        // Only generated XML and the normalized readme have inline sizes.
        const descriptor = file.startsWith('extension/') && file !== 'extension/readme.md';
        const header = Buffer.alloc(30);
        header.writeUInt32LE(0x04034b50);
        header.writeUInt16LE(20, 4);
        header.writeUInt16LE(descriptor ? 0x808 : 0x800, 6);
        header.writeUInt16LE(8, 8);
        header.writeUInt16LE(0x2821, 12); // 2000-01-01 at midnight, independent of host time zone.
        header.writeUInt16LE(name.length, 26);
        const sizes = Buffer.alloc(16);
        sizes.writeUInt32LE(0x08074b50);
        sizes.writeUInt32LE(crc32(bytes), 4);
        sizes.writeUInt32LE(compressed.length, 8);
        sizes.writeUInt32LE(bytes.length, 12);
        if (!descriptor) sizes.copy(header, 14, 4);

        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50);
        central.writeUInt16LE(0x033f, 4);
        header.copy(central, 6, 4);
        sizes.copy(central, 16, 4);
        central.writeUInt16LE(descriptor ? 0o100644 : 0o100664, 40);
        central.writeUInt32LE(offset, 42);
        directory.push(central, name);
        data.push(header, name, compressed);
        if (descriptor) data.push(sizes);
        offset += header.length + name.length + compressed.length + (descriptor ? sizes.length : 0);
    }
    const index = Buffer.concat(directory);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(entries.size, 8);
    end.writeUInt16LE(entries.size, 10);
    end.writeUInt32LE(index.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...data, index, end]);
}

export function buildVsix(root: string, profile: Profile) {
    assert(profile === 'product' || profile === 'probe', 'Unknown extension profile');
    const files = payload(root, profile);
    const entries = new Map<string, Buffer>();
    entries.set('extension.vsixmanifest', manifest(files.get('package.json')!, profile));
    // The closed, ASCII inventory is sorted without using host locale data.
    for (const file of [...files.keys()].sort((a, b) => Buffer.compare(
        Buffer.from(a.toLowerCase()), Buffer.from(b.toLowerCase())))) {
        entries.set('extension/' + (file === 'README.md' ? 'readme.md' : file), files.get(file)!);
    }
    return zip(new Map([['[Content_Types].xml', contentTypes([...entries.keys()])], ...entries]));
}
