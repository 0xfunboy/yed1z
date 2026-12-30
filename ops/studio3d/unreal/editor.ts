// Project assets only. Importing the generator never starts the Editor or runs generated code.
import {importSource} from './editor-import.ts';
import {sequenceSource} from './editor-sequence.ts';
import {materialSource} from './runtime-material.ts';

const descriptor={
    FileVersion:3,Version:1,VersionName:'1.0',FriendlyName:'YED1Z Studio',
    Description:'Import the two staged Harbor models and prepare a local review sequence.',
    Category:'Editor',CreatedBy:'YED1Z',CanContainContent:false,EnabledByDefault:false,
    Modules:[{Name:'Yed1zStudio',Type:'Editor',LoadingPhase:'Default'}],
    Plugins:['Interchange','InterchangeAssets','MovieRenderPipeline'].map(Name=>({Name,Enabled:true}))
};
const rules=String.raw`using UnrealBuildTool;

public class Yed1zStudio : ModuleRules
{
    public Yed1zStudio(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine" });
        PrivateDependencyModuleNames.AddRange(new[] {
            "UnrealEd", "AssetRegistry", "Projects", "Json", "InterchangeCore", "InterchangeEngine", "InterchangePipelines",
            "Kismet", "MaterialEditor", "LevelSequence", "MovieScene", "MovieSceneTracks",
            "MovieRenderPipelineCore", "MovieRenderPipelineRenderPasses",
            "ToolMenus", "Slate", "SlateCore"
        });
    }
}
`;

const header=String.raw`#pragma once

#include "CoreMinimal.h"
#include "Commandlets/Commandlet.h"
#include "Yed1zImportCommandlet.generated.h"

UCLASS()
class YED1ZSTUDIO_API UYed1zImportCommandlet final : public UCommandlet
{
    GENERATED_BODY()
public:
    UYed1zImportCommandlet();
    virtual int32 Main(const FString& Params) override;
    static bool ImportProject();
};
`;

const moduleSource=String.raw`#include "Yed1zImportCommandlet.h"
#include "Editor.h"
#include "Framework/Commands/UIAction.h"
#include "LevelSequence.h"
#include "Misc/MessageDialog.h"
#include "Modules/ModuleManager.h"
#include "Subsystems/AssetEditorSubsystem.h"
#include "ToolMenus.h"

#define LOCTEXT_NAMESPACE "FYed1zStudioModule"

class FYed1zStudioModule final : public IModuleInterface
{
public:
    virtual void StartupModule() override
    {
        if (!IsRunningCommandlet())
        {
            UToolMenus::RegisterStartupCallback(
                FSimpleMulticastDelegate::FDelegate::CreateRaw(this, &FYed1zStudioModule::ExtendTools));
        }
    }

    virtual void ShutdownModule() override
    {
        if (!IsRunningCommandlet())
        {
            UToolMenus::UnRegisterStartupCallback(this);
            UToolMenus::UnregisterOwner(this);
        }
    }

private:
    static void Import()
    {
        if (!GEditor || GEditor->PlayWorld) return;
        const FText Prompt = LOCTEXT("Confirm",
            "Import the two Harbor GLBs, open a new level and save generated assets to Content/Yed1z? Save any open work first.");
        if (FMessageDialog::Open(EAppMsgType::YesNo, Prompt) != EAppReturnType::Yes) return;
        const bool bOK = UYed1zImportCommandlet::ImportProject();
        FMessageDialog::Open(EAppMsgType::Ok, bOK
            ? LOCTEXT("Ready", "Harbor is ready for Play and Sequencer review. Check Saved/Yed1z/Import.json.")
            : LOCTEXT("Failed", "Import stopped. Review LogYed1zImport in the Output Log. Use a fresh project for a new import."));
    }

    static void OpenSequence()
    {
        if (!GEditor || GEditor->PlayWorld) return;
        ULevelSequence* Sequence = LoadObject<ULevelSequence>(nullptr, TEXT("/Game/Yed1z/Sequences/Harbor.Harbor"));
        UAssetEditorSubsystem* Editors = GEditor->GetEditorSubsystem<UAssetEditorSubsystem>();
        if (Sequence && Editors) Editors->OpenEditorForAsset(Sequence);
        else FMessageDialog::Open(EAppMsgType::Ok, LOCTEXT("NoSequence", "Import Harbor and open its level first."));
    }

    void ExtendTools()
    {
        FToolMenuOwnerScoped Owner(this);
        UToolMenu* Menu = UToolMenus::Get()->ExtendMenu("LevelEditor.MainMenu.Tools");
        FToolMenuSection& Section = Menu->AddSection("Yed1zStudio", LOCTEXT("Title", "YED1Z Studio"));
        Section.AddMenuEntry("Yed1zImport", LOCTEXT("Import", "Import Harbor"),
            LOCTEXT("Staged", "Prepare the staged project in a clean content folder."),
            FSlateIcon(), FUIAction(FExecuteAction::CreateStatic(&FYed1zStudioModule::Import)));
        Section.AddMenuEntry("Yed1zSequence", LOCTEXT("Review", "Open Harbor Sequence"),
            LOCTEXT("Open", "Review the camera cut and edit its transform keys."),
            FSlateIcon(), FUIAction(FExecuteAction::CreateStatic(&FYed1zStudioModule::OpenSequence)));
    }
};

IMPLEMENT_MODULE(FYed1zStudioModule, Yed1zStudio)
#undef LOCTEXT_NAMESPACE
`;

/** Keys are relative to the generated .uproject. No user text or paths enter the plugin. */
export function editorFiles():Record<string,string>{
    const root='Plugins/Yed1zStudio/';
    const module=root+'Source/Yed1zStudio/';
    return {
        [root+'Yed1zStudio.uplugin']:JSON.stringify(descriptor,null,2)+'\n',
        [module+'Yed1zStudio.Build.cs']:rules,
        [module+'Public/Yed1zImportCommandlet.h']:header,
        [module+'Private/Yed1zStudio.cpp']:moduleSource,
        [module+'Private/Yed1zImportCommandlet.cpp']:importSource(materialSource,sequenceSource)
    };
}
