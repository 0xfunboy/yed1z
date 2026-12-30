/** All paths in commands are inside the private build namespace. */
export const game = 'Yed1zHarbor';
export const project = '/work/Project/' + game + '.uproject';
export const map = '/Game/Yed1z/Maps/Harbor';
export const sequence = '/Game/Yed1z/Sequences/Harbor';
export const preset = '/Game/Yed1z/Sequences/Output';
export const tests = ['Yed1z.Harbor.Rules', 'Yed1z.Harbor.Assets'];
export const binary = 'Package/Linux/' + game + '/Binaries/Linux/' + game;
export const build = 'Engine/Build/BatchFiles/Linux/Build.sh';
export const uat = 'Engine/Build/BatchFiles/RunUAT.sh';
export const editor = 'Engine/Binaries/Linux/UnrealEditor';
export type Stage = 'compile' | 'import' | 'automation' | 'package' | 'playtest' | 'render';
export interface Step { stage: Stage; argv: string[]; minutes: number }

export class OperatorError extends Error {}
export function requireBuild(value: unknown, detail: string): asserts value {
    if (!value) throw new OperatorError(detail);
}

export function commands(render: boolean): Step[] {
    const silent = ['-unattended', '-nop4', '-nosplash', '-NoSound', '-stdout', '-FullStdOutLogOutput'];
    const headless = [...silent, '-nullrhi'];
    const executable = '/ue/' + editor;
    const steps: Step[] = [
        {stage:'compile', minutes:90, argv:['/ue/' + build, game + 'Editor', 'Linux', 'Development',
            '-Project=' + project, '-NoHotReloadFromIDE', '-MaxParallelActions=4']},
        {stage:'import', minutes:60, argv:[executable, project, '-run=Yed1zImport', ...headless]},
        {stage:'automation', minutes:30, argv:[executable, project, ...headless,
            '-ExecCmds=Automation RunTest ' + tests.join('+') + ';Quit', '-ReportExportPath=/work/Tests']},
        {stage:'package', minutes:180, argv:['/ue/' + uat, 'BuildCookRun', '-project=' + project,
            '-platform=Linux', '-clientconfig=Development', '-build', '-cook', '-map=' + map,
            '-stage', '-pak', '-package', '-archive', '-archivedirectory=/work/Package',
            '-unattended', '-nop4', '-utf8output', '-noeditorbuild', '-additionalcookeroptions=-NullRHI']},
        {stage:'playtest', minutes:10, argv:['/work/' + binary, map, '-Yed1zPlaytest', ...headless]},
    ];
    if (render) steps.push({stage:'render', minutes:120, argv:[executable, project, map, '-game',
        '-LevelSequence=' + sequence + '.Harbor', '-MoviePipelineConfig=' + preset + '.Output',
        '-RenderOffscreen', '-vulkan', '-NoTextureStreaming', '-ResX=1280', '-ResY=720', ...silent]});
    return steps;
}

export type Request =
    | {mode:'plan'; archive?:string; render:boolean}
    | {mode:'extract'; archive:string; output:string; approve:string}
    | {mode:'verify-import'; archive:string; project:string; engine:string; approve:string}
    | {mode:'check'; engine:string; render:boolean}
    | {mode:'run'; engine:string; archive:string; output:string; approve:string; render:boolean};

export function parse(argv: string[]): Request {
    const usage = 'Use --plan [--archive ZIP], --check --engine DIR or --run --engine DIR --archive ZIP --output NEW_DIR --approve SHA256. Optional --render. Use --extract --archive ZIP --output NEW_DIR --approve SHA256 for verified sources only. Use --verify-import --archive ZIP --approve SHA256 --project DIR --engine DIR to review an existing import.';
    const [mode,...args] = argv;
    const values = new Map<string,string>();
    for (let i=0; i<args.length; i++) {
        const name = args[i];
        requireBuild(!values.has(name), usage);
        const value = name === '--render' ? 'yes' : args[++i];
        requireBuild(value && !value.startsWith('-') && !value.includes('\0'), usage);
        values.set(name,value);
    }
    const render = values.delete('--render');
    const archive = values.get('--archive'), engine = values.get('--engine');
    if (mode === '--plan' && (!values.size || (values.size===1 && archive))) return {mode:'plan',archive,render};
    if (mode === '--check' && engine && values.size===1) return {mode:'check',engine,render};
    const output = values.get('--output'), approve = values.get('--approve');
    const project=values.get('--project');
    if(mode==='--verify-import' && !render && archive && project && engine && approve && /^[a-f0-9]{64}$/.test(approve) && values.size===4)
        return {mode:'verify-import',archive,approve,project,engine};
    if (mode==='--extract' && !render && archive && output && approve && /^[a-f0-9]{64}$/.test(approve) && values.size===3) return {mode:'extract',archive,output,approve};
    requireBuild(mode==='--run' && engine && archive && output && approve && /^[a-f0-9]{64}$/.test(approve) && values.size===4, usage);
    return {mode:'run',engine,archive,output,approve,render};
}
